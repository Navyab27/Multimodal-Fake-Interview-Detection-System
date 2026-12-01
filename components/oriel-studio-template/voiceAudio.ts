/**
 * Browser audio plumbing for Alex's open-source voice stack.
 *
 *  MicStreamer  – microphone → 16 kHz mono Float32 frames (AudioWorklet, echo-cancelled)
 *  encodeWav    – Float32 frames → 16-bit PCM WAV Blob (for /interview/voice/* uploads)
 *  floatTo16    – Float32 → Int16 PCM (for the live WebSocket)
 *  PcmPlayer    – gapless playback of streamed PCM16 chunks (Kokoro TTS), stoppable for barge-in
 */

export const TARGET_SAMPLE_RATE = 16000

const WORKLET_SOURCE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.chunks = []; this.length = 0 }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel) {
      this.chunks.push(channel.slice())
      this.length += channel.length
      if (this.length >= 2048) {
        const merged = new Float32Array(this.length)
        let offset = 0
        for (const c of this.chunks) { merged.set(c, offset); offset += c.length }
        this.port.postMessage(merged, [merged.buffer])
        this.chunks = []
        this.length = 0
      }
    }
    return true
  }
}
registerProcessor("pcm-capture", PcmCaptureProcessor)
`

/** Block-average decimation (only used if the browser refuses a 16 kHz AudioContext). */
function makeDownsampler(fromRate: number) {
  const ratio = fromRate / TARGET_SAMPLE_RATE
  let carry = new Float32Array(0)
  return (input: Float32Array): Float32Array => {
    const data = new Float32Array(carry.length + input.length)
    data.set(carry)
    data.set(input, carry.length)
    const outLength = Math.floor(data.length / ratio)
    const out = new Float32Array(outLength)
    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio)
      const end = Math.min(data.length, Math.floor((i + 1) * ratio))
      let sum = 0
      for (let j = start; j < end; j++) sum += data[j]
      out[i] = sum / Math.max(1, end - start)
    }
    carry = data.slice(Math.floor(outLength * ratio))
    return out
  }
}

export class MicStreamer {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private node: AudioWorkletNode | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private sink: GainNode | null = null

  constructor(private onFrame: (pcm16k: Float32Array) => void) {}

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    })
    try {
      // Chrome resamples the mic properly when the context runs at 16 kHz.
      this.ctx = new AudioContext({ sampleRate: TARGET_SAMPLE_RATE })
    } catch {
      this.ctx = new AudioContext()
    }
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }))
    try {
      await this.ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    this.source = this.ctx.createMediaStreamSource(this.stream)
    this.node = new AudioWorkletNode(this.ctx, "pcm-capture")
    const downsample = this.ctx.sampleRate === TARGET_SAMPLE_RATE ? null : makeDownsampler(this.ctx.sampleRate)
    this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      this.onFrame(downsample ? downsample(e.data) : e.data)
    }
    // A silent sink keeps the worklet in the rendering graph without echoing the mic.
    this.sink = this.ctx.createGain()
    this.sink.gain.value = 0
    this.source.connect(this.node)
    this.node.connect(this.sink)
    this.sink.connect(this.ctx.destination)
    if (this.ctx.state === "suspended") await this.ctx.resume()
  }

  stop(): void {
    try {
      this.node?.port.close()
      this.source?.disconnect()
      this.node?.disconnect()
      this.sink?.disconnect()
    } catch {
      /* already torn down */
    }
    this.stream?.getTracks().forEach((t) => t.stop())
    this.ctx?.close().catch(() => {})
    this.ctx = this.stream = this.node = this.source = this.sink = null
  }
}

export function floatTo16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

export function encodeWav(chunks: Float32Array[], sampleRate = TARGET_SAMPLE_RATE): Blob {
  const length = chunks.reduce((n, c) => n + c.length, 0)
  const buffer = new ArrayBuffer(44 + length * 2)
  const view = new DataView(buffer)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, "RIFF")
  view.setUint32(4, 36 + length * 2, true)
  writeStr(8, "WAVE")
  writeStr(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, "data")
  view.setUint32(40, length * 2, true)
  let offset = 44
  for (const chunk of chunks) {
    const pcm = floatTo16(chunk)
    for (let i = 0; i < pcm.length; i++, offset += 2) view.setInt16(offset, pcm[i], true)
  }
  return new Blob([buffer], { type: "audio/wav" })
}

export function rms(frame: Float32Array): number {
  let sum = 0
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]
  return Math.sqrt(sum / Math.max(1, frame.length))
}

export class PcmPlayer {
  private ctx: AudioContext
  private gain: GainNode
  private sources = new Set<AudioBufferSourceNode>()
  private nextTime = 0
  private streamEnded = true
  private playing = false
  private sampleRate = 24000
  muted = false
  onPlayingChange?: (playing: boolean) => void

  constructor() {
    this.ctx = new AudioContext()
    this.gain = this.ctx.createGain()
    this.gain.connect(this.ctx.destination)
  }

  async resume(): Promise<void> {
    if (this.ctx.state === "suspended") await this.ctx.resume()
  }

  private setPlaying(p: boolean) {
    if (this.playing !== p) {
      this.playing = p
      this.onPlayingChange?.(p)
    }
  }

  get isPlaying(): boolean {
    return this.playing
  }

  beginStream(sampleRate: number): void {
    this.sampleRate = sampleRate || 24000
    this.streamEnded = false
  }

  enqueue(data: ArrayBuffer): void {
    const pcm = new Int16Array(data)
    if (!pcm.length) return
    const floats = new Float32Array(pcm.length)
    for (let i = 0; i < pcm.length; i++) floats[i] = pcm[i] / 32768
    const buffer = this.ctx.createBuffer(1, floats.length, this.sampleRate)
    buffer.copyToChannel(floats, 0)
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    src.connect(this.gain)
    const startAt = Math.max(this.ctx.currentTime + 0.03, this.nextTime)
    src.start(startAt)
    this.nextTime = startAt + buffer.duration
    this.sources.add(src)
    src.onended = () => {
      this.sources.delete(src)
      if (!this.sources.size && this.streamEnded) this.setPlaying(false)
    }
    this.setPlaying(true)
  }

  /** Server finished sending this utterance; `playing` flips false once the queue drains. */
  endStream(): void {
    this.streamEnded = true
    if (!this.sources.size) this.setPlaying(false)
  }

  /** Barge-in / mute-skip: silence immediately and drop everything queued. */
  stop(): void {
    this.streamEnded = true
    this.sources.forEach((s) => {
      s.onended = null
      try {
        s.stop()
      } catch {
        /* not started */
      }
    })
    this.sources.clear()
    this.nextTime = 0
    this.setPlaying(false)
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    this.gain.gain.value = muted ? 0 : 1
  }

  close(): void {
    this.stop()
    this.ctx.close().catch(() => {})
  }
}

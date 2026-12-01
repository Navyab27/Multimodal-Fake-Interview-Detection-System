"use client"

import OrielStudioTemplate from "./oriel-studio-template"

export default function Demo() {
  // w-full is load-bearing: 21st centres every demo in a flex wrapper, and a
  // flex item left at width:auto shrinks to fit its contents.
  return (
    <div className="w-full">
      <OrielStudioTemplate
        brand="VantaOS"
        headline="The intelligent recruitment OS for high-impact campus careers."
        services="CAMPUS RECRUITMENT / TALENT ACQUISITION / PLACEMENT MANAGEMENT / HIRING ANALYTICS / CAREER DEVELOPMENT"
        heroImageUrl="/mid-page.webp"
        email="hello@vantaos.ai"
        logoUrl="/logo.webp"
        logoIconUrl="/V Logo.webp"
      />
    </div>
  )
}

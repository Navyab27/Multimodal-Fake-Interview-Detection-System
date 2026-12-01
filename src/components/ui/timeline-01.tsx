import { Building2, Calendar, CalendarDays, Check, Flag } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export interface TimelineTask {
  key: string;
  label: string;
  done: boolean;
}

export interface ExperienceItem {
  title: string;
  company: string;
  period: string;
  description: string;
  technologies: string[];
  /* Optional — used by the Preparation timeline */
  tasks?: TimelineTask[];
  state?: "done" | "today" | "upcoming" | "milestone";
  icon?: "company" | "calendar" | "flag";
}

export const defaultExperiences: ExperienceItem[] = [
  {
    title: "Senior Full Stack Developer",
    company: "TechCorp Solutions",
    period: "2023 - Present",
    description:
      "Led the development of enterprise-scale web applications, mentored junior developers, and implemented best practices for code quality and performance optimization.",
    technologies: ["React", "Node.js", "TypeScript", "AWS", "MongoDB"],
  },
  {
    title: "Full Stack Developer",
    company: "Digital Innovations Inc",
    period: "2021 - 2023",
    description:
      "Developed and maintained multiple client projects, implemented responsive designs, and integrated third-party APIs for enhanced functionality.",
    technologies: ["React", "Express.js", "PostgreSQL", "Docker", "Redis"],
  },
  {
    title: "Frontend Developer",
    company: "WebTech Studios",
    period: "2018 - 2021",
    description:
      "Created responsive and interactive user interfaces, collaborated with designers, and optimized application performance.",
    technologies: ["React", "JavaScript", "SASS", "Webpack", "Jest"],
  },
];

export interface TimelineProps {
  className?: string;
  items?: ExperienceItem[];
  fullWidth?: boolean;
  /** Called when a task checkbox is clicked (only for items with `tasks`). */
  onToggleTask?: (key: string) => void;
}

const DOT: Record<NonNullable<ExperienceItem["state"]>, string> = {
  done: "border-emerald-500 bg-emerald-500",
  today: "border-[#2e2a72] bg-[#2e2a72] animate-pulse",
  upcoming: "border-primary bg-background",
  milestone: "border-amber-500 bg-amber-400",
};

export default function Timeline({
  className = "",
  items = defaultExperiences,
  fullWidth = false,
  onToggleTask,
}: TimelineProps = {}) {
  const experiences = items;

  return (
    <div
      className={`mx-auto ${
        fullWidth ? "w-full max-w-none" : "max-w-(--breakpoint-sm) max-w-2xl"
      } px-6 py-12 md:py-20 ${className}`}
    >
      <div className="relative ml-3">
        {/* Timeline line */}
        <div className="absolute top-4 bottom-0 left-0 border-l-2 border-border/80" />

        {experiences.map(
          ({ company, description, period, technologies, title, tasks, state, icon }, index) => {
            const Icon = icon === "calendar" ? CalendarDays : icon === "flag" ? Flag : Building2;
            return (
              <div className="relative pb-12 pl-8 last:pb-0" key={index}>
                {/* Timeline dot */}
                <div
                  className={`absolute top-3 left-px h-3 w-3 -translate-x-1/2 rounded-full border-2 ring-8 ring-background ${
                    state ? DOT[state] : "border-primary bg-background"
                  }`}
                />

                {/* Content */}
                <div className={`space-y-3 ${state === "done" ? "opacity-70" : ""}`}>
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                        state === "today"
                          ? "bg-[#2e2a72] text-white"
                          : state === "milestone"
                            ? "bg-amber-100 text-amber-700"
                            : state === "done"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-accent text-muted-foreground"
                      }`}
                    >
                      {state === "done" ? <Check className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
                    </div>
                    <span className="font-medium text-base text-foreground">{company}</span>
                    {state === "today" && (
                      <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#EAE9FD] text-[#2e2a72] border border-[#2e2a72]/20">
                        Today
                      </span>
                    )}
                  </div>
                  <div>
                    <h3 className="font-medium text-xl tracking-[-0.01em] text-foreground">{title}</h3>
                    <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4" />
                      <span>{period}</span>
                    </div>
                  </div>

                  {tasks?.length ? (
                    <ul className="space-y-1.5">
                      {tasks.map((t) => (
                        <li key={t.key} className="flex items-start gap-2.5">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={t.done}
                            aria-label={`Mark task done: ${t.label}`}
                            disabled={!onToggleTask}
                            onClick={() => onToggleTask?.(t.key)}
                            className={`mt-0.5 h-[18px] w-[18px] shrink-0 rounded-md border-2 flex items-center justify-center transition-all ${
                              t.done
                                ? "bg-[#2e2a72] border-[#2e2a72] text-white"
                                : "border-neutral-300 bg-white hover:border-[#2e2a72]"
                            }`}
                          >
                            {t.done && <Check className="h-3 w-3" strokeWidth={3.5} />}
                          </button>
                          <span
                            className={`text-sm leading-relaxed ${
                              t.done ? "text-muted-foreground line-through" : "text-foreground/80"
                            }`}
                          >
                            {t.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    description && (
                      <p className="text-pretty text-muted-foreground text-sm sm:text-base leading-relaxed">
                        {description}
                      </p>
                    )
                  )}

                  {technologies.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {technologies.map((tech) => (
                        <Badge className="rounded-full" key={tech} variant="secondary">
                          {tech}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          },
        )}
      </div>
    </div>
  );
}

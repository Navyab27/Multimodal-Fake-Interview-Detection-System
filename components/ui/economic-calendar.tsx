// components/ui/economic-calendar.tsx
import * as React from "react";
import { motion, type Variants } from "framer-motion";
import { ChevronLeft, ChevronRight, Code2 } from "lucide-react";
import { cn } from "@/lib/utils";

// Type definition for a single economic event
export interface EconomicEvent {
  countryCode: string;
  time: string;
  eventName: string;
  actual: string | null;
  forecast: string | null;
  prior: string | null;
  impact: 'high' | 'medium' | 'low';
  /** Label left of the time chip (default "Today"). */
  dayLabel?: string;
  /** Short text shown in a round badge instead of the country flag (e.g. "PD", "DSA"). */
  badge?: string;
  /** Optional click handler for event selection */
  onClick?: () => void;
}

// Props for the main component
interface EconomicCalendarProps {
  title: string;
  events: EconomicEvent[];
  className?: string;
  /** Labels of the three value columns (default Actual / Forecast / Prior). */
  columnLabels?: [string, string, string];
  /** Replaces the default footer link; pass null to hide it. */
  footer?: React.ReactNode;
  /** Layout mode: 'grid' (flows vertically downward) or 'horizontal' (carousel scroll). Defaults to 'grid'. */
  layout?: "grid" | "horizontal";
}

// A simple volatility icon component
const VolatilityIcon = ({ impact }: { impact: EconomicEvent['impact'] }) => {
  const barCount = impact === 'high' ? 3 : impact === 'medium' ? 2 : 1;
  return (
    <div className="flex items-end gap-0.5 h-4">
      {Array.from({ length: 3 }).map((_, i) => (
        <span
          key={i}
          className={cn(
            "w-1 rounded-full",
            i === 0 ? "h-2" : i === 1 ? "h-3" : "h-4",
            i < barCount ? "bg-foreground/80" : "bg-muted"
          )}
        />
      ))}
    </div>
  );
};

export const EconomicCalendar = React.forwardRef<
  HTMLDivElement,
  EconomicCalendarProps
>(({ title, events, className, columnLabels = ["Actual", "Forecast", "Prior"], footer, layout = "grid" }, ref) => {
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = React.useState(false);
  const [canScrollRight, setCanScrollRight] = React.useState(true);

  // Function to handle scrolling and update button states
  const handleScroll = () => {
    if (layout !== "horizontal") return;
    const container = scrollContainerRef.current;
    if (container) {
      const scrollLeft = container.scrollLeft;
      const scrollWidth = container.scrollWidth;
      const clientWidth = container.clientWidth;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 1);
    }
  };

  // Scroll function for navigation buttons
  const scroll = (direction: "left" | "right") => {
    const container = scrollContainerRef.current;
    if (container) {
      const scrollAmount = container.clientWidth * 0.8;
      container.scrollBy({
        left: direction === "left" ? -scrollAmount : scrollAmount,
        behavior: "smooth",
      });
    }
  };

  React.useEffect(() => {
    if (layout !== "horizontal") return;
    const container = scrollContainerRef.current;
    if (container) {
      container.addEventListener("scroll", handleScroll);
      handleScroll(); // Initial check
      return () => container.removeEventListener("scroll", handleScroll);
    }
  }, [events, layout]);

  // Framer Motion variants for animations
  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.08,
      },
    },
  };

  const itemVariants: Variants = {
    hidden: { y: 20, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: {
        type: "spring",
        stiffness: 100,
        damping: 14,
      },
    },
  };

  const renderCardContent = (event: EconomicEvent) => (
    <>
      <div className="flex justify-between items-center mb-3">
        <div className="flex items-center gap-2">
          <p className="text-sm text-muted-foreground">{event.dayLabel ?? "Today"}</p>
          <span className="text-sm font-semibold text-red-500 bg-red-500/10 px-2 py-0.5 rounded-md">
            {event.time}
          </span>
        </div>
        <VolatilityIcon impact={event.impact} />
      </div>

      <div className="flex items-center gap-3 mb-4">
        {event.badge ? (
          <span className="h-8 w-8 shrink-0 rounded-full bg-muted text-foreground text-[10px] font-black flex items-center justify-center">
            {event.badge}
          </span>
        ) : (
          <img
            src={`https://flagcdn.com/w40/${event.countryCode.toLowerCase()}.webp`}
            alt={`${event.countryCode} flag`}
            className="h-8 w-8 rounded-full object-cover bg-muted"
          />
        )}
        <h3 className="font-semibold text-foreground truncate" title={event.eventName}>{event.eventName}</h3>
      </div>

      <div className="grid grid-cols-3 text-center text-sm">
        <div>
          <p className="text-muted-foreground">{columnLabels[0]}</p>
          <p className="font-medium text-foreground mt-1">{event.actual ?? "—"}</p>
        </div>
        <div>
          <p className="text-muted-foreground">{columnLabels[1]}</p>
          <p className="font-medium text-foreground mt-1">{event.forecast ?? "—"}</p>
        </div>
        <div>
          <p className="text-muted-foreground">{columnLabels[2]}</p>
          <p className="font-medium text-foreground mt-1">{event.prior ?? "—"}</p>
        </div>
      </div>
    </>
  );

  return (
    <div ref={ref} data-slot="economic-calendar" className={cn("w-full max-w-6xl mx-auto font-sans p-4", className)}>
      {/* Header */}
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
          {title}
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </h2>
        <div className="flex items-center gap-2">
          {layout === "horizontal" && canScrollLeft && (
            <motion.button
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              onClick={() => scroll("left")}
              aria-label="Scroll left"
              className="p-1.5 rounded-full bg-background border hover:bg-muted transition-colors"
            >
              <ChevronLeft className="h-5 w-5 text-foreground" />
            </motion.button>
          )}
          {layout === "horizontal" && canScrollRight && (
            <motion.button
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              onClick={() => scroll("right")}
              aria-label="Scroll right"
              className="p-1.5 rounded-full bg-background border hover:bg-muted transition-colors"
            >
              <ChevronRight className="h-5 w-5 text-foreground" />
            </motion.button>
          )}
          <Code2 className="h-6 w-6 text-muted-foreground ml-2" />
        </div>
      </div>

      {/* Events Container — Grid (flowing downwards) or Horizontal Carousel */}
      {layout === "horizontal" ? (
        <div
          ref={scrollContainerRef}
          className="flex gap-4 overflow-x-auto pb-4 scroll-smooth scrollbar-hide"
        >
          <motion.div
            className="flex flex-nowrap gap-4"
            variants={containerVariants}
            initial="hidden"
            animate="visible"
          >
            {events.map((event, index) => (
              <motion.div
                key={index}
                variants={itemVariants}
                onClick={event.onClick}
                className={cn(
                  "flex-shrink-0 w-72 bg-card border rounded-2xl p-4 shadow-sm hover:shadow-md transition-all duration-300",
                  event.onClick && "cursor-pointer hover:border-[#2e2a72]/50 dark:hover:border-[#FAD5CA]/50 hover:-translate-y-0.5"
                )}
              >
                {renderCardContent(event)}
              </motion.div>
            ))}
          </motion.div>
        </div>
      ) : (
        <div className="w-full pb-3">
          <motion.div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5"
            variants={containerVariants}
            initial="hidden"
            animate="visible"
          >
            {events.map((event, index) => (
              <motion.div
                key={index}
                variants={itemVariants}
                onClick={event.onClick}
                className={cn(
                  "w-full bg-card border rounded-2xl p-4 shadow-sm hover:shadow-md transition-all duration-300",
                  event.onClick && "cursor-pointer hover:border-[#2e2a72]/50 dark:hover:border-[#FAD5CA]/50 hover:-translate-y-0.5"
                )}
              >
                {renderCardContent(event)}
              </motion.div>
            ))}
          </motion.div>
        </div>
      )}
      
      {/* Footer Link */}
      {footer === undefined ? (
        <a href="#" className="text-sm text-blue-500 hover:underline mt-2 inline-block">
          See all market events ›
        </a>
      ) : (
        footer
      )}
    </div>
  );
});

EconomicCalendar.displayName = "EconomicCalendar";

import { stepper, type Status } from "@/config/app";
import { Icon } from "./Icon";
import { cn } from "./cn";

type Step = (typeof stepper.steps)[number];

/**
 * Status timeline in the idea detail (phase 14b): the five steps of the stepper (decision Q4) as rows, each with a
 * short line on what happens there, so long labels such as "Inte just nu" never wrap badly.
 * Done steps are pine, the council step is indigo while the idea is with the council, the rest are light. Every circle
 * shows its step icon (phase 18, plan Z3 point 7).
 */
export function StatusTimeline({
  status,
  labels,
  notes,
}: {
  status: Status;
  /** Step labels; "decision" is already "Inte just nu" when the outcome is not now. */
  labels: Record<Step, string>;
  /** One short line per step. */
  notes: Record<Step, string>;
}) {
  const filled = stepper.filled[status];
  const last = stepper.steps.length - 1;
  return (
    <ol className="mt-1">
      {stepper.steps.map((step, i) => {
        const done = i < filled;
        const council = status === "sent_to_council" && i === stepper.councilStep;
        const current = council || (done && i === filled - 1);
        // The line under a step is pine when the next step is done too.
        const lineDone = i + 1 < filled;
        return (
          <li key={step} aria-current={current ? "step" : undefined} className="relative flex gap-3 pb-3.5 last:pb-0">
            {i < last && (
              <span
                aria-hidden="true"
                className={cn("absolute top-[26px] bottom-0.5 left-[11px] w-0.5 rounded-full", lineDone ? "bg-primary" : "bg-step-todo")}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                "relative grid h-6 w-6 flex-none place-items-center rounded-full",
                done
                  ? "bg-primary text-on-primary"
                  : council
                    ? "border-2 border-indigo bg-indigo-soft text-indigo"
                    : "border-2 border-step-todo text-step-todo-text",
              )}
            >
              <Icon name={stepper.icons[step]} size={13} stroke={2.2} />
            </span>
            <span className="min-w-0 flex-1 pt-0.5">
              <span
                className={cn(
                  "block text-[15px] leading-[1.25] font-bold",
                  done ? "text-ink" : council ? "text-indigo" : "text-step-todo-text",
                )}
              >
                {labels[step]}
              </span>
              <span className={cn("mt-0.5 block text-[13px] leading-[1.4] font-medium", done || council ? "text-muted" : "text-step-todo-text")}>
                {notes[step]}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

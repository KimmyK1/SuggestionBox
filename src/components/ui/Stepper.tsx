import { stepper, type Status } from "@/config/app";
import { cn } from "./cn";

type StepperProps = {
  status: Status;
  labels: Record<(typeof stepper.steps)[number], string>;
  /** Label for the decision step when the outcome is Inte just nu. */
  notNowLabel: string;
};

/**
 * Status stepper (.steps), 5 steps (decision Q4).
 * Done steps are pine, the current council step is indigo, the rest are light.
 * Draft for phase 1. Shown to the owner in phase 2 before polishing.
 */
export function Stepper({ status, labels, notNowLabel }: StepperProps) {
  const filled = stepper.filled[status];
  return (
    <ol className="mt-1.5 mb-1 grid grid-cols-5 gap-1.5">
      {stepper.steps.map((step, i) => {
        const isDone = i < filled;
        const isCouncil = status === "sent_to_council" && i === stepper.councilStep;
        const label = step === "decision" && status === "not_now" ? notNowLabel : labels[step];
        return (
          <li
            key={step}
            aria-current={isCouncil || (isDone && i === filled - 1) ? "step" : undefined}
            className={cn(
              "text-step before:mb-[7px] before:block before:h-1 before:rounded-full before:content-['']",
              isDone
                ? "text-primary before:bg-primary"
                : isCouncil
                  ? "text-indigo before:bg-indigo"
                  : "text-step-todo-text before:bg-step-todo",
            )}
          >
            {label}
          </li>
        );
      })}
    </ol>
  );
}

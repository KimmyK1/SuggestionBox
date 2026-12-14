import { Fragment } from "react";

/**
 * Renders a translated string that may contain <b>bold</b> parts.
 * Only <b> is supported, everything else is shown as plain text.
 */
export function RichText({ text, boldClassName }: { text: string; boldClassName?: string }) {
  const parts = text.split(/(<b>.*?<\/b>)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("<b>") && part.endsWith("</b>") ? (
          <b key={i} className={boldClassName}>
            {part.slice(3, -4)}
          </b>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

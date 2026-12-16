import { Fragment, type ReactNode } from "react";

function renderInlineMarkdown(text: string, prefix: string): ReactNode[] {
  const regex =
    /(<a?:[a-zA-Z0-9_]+:\d+>|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*]+\*|`[^`]+`)/g;
  return String(text || "")
    .split(regex)
    .map((part, idx) => {
      const key = `${prefix}-${idx}`;
      if (!part) return null;
      const emojiMatch = part.match(/^<(a)?:([a-zA-Z0-9_]+):(\d+)>$/);
      if (emojiMatch) {
        const animated = Boolean(emojiMatch[1]);
        const name = emojiMatch[2] ?? "emoji";
        const id = emojiMatch[3] ?? "";
        return (
          <img
            key={key}
            src={`https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}?size=48`}
            alt={`:${name}:`}
            title={`:${name}:`}
            style={{
              width: 20,
              height: 20,
              verticalAlign: "text-bottom",
              display: "inline-block",
              margin: "0 1px",
            }}
          />
        );
      }
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={key} style={{ color: "#ffffff", fontWeight: 700 }}>
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith("__") && part.endsWith("__") && part.length > 4) {
        return (
          <span key={key} style={{ textDecoration: "underline" }}>
            {part.slice(2, -2)}
          </span>
        );
      }
      if (part.startsWith("~~") && part.endsWith("~~") && part.length > 4) {
        return (
          <span key={key} style={{ textDecoration: "line-through", opacity: 0.7 }}>
            {part.slice(2, -2)}
          </span>
        );
      }
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        return <em key={key}>{part.slice(1, -1)}</em>;
      }
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={key}
            className="mono"
            style={{
              background: "#1a1a1e",
              padding: "1px 5px",
              borderRadius: 4,
              fontSize: 12.5,
              color: "#e4e4e7",
            }}
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <Fragment key={key}>{part}</Fragment>;
    });
}

export function DiscordMessageMarkdown({ content }: { content: string }) {
  return (
    <>
      {String(content || "")
        .split(/(```[\s\S]*?```)/g)
        .map((block, bIdx) => {
          if (block.startsWith("```") && block.endsWith("```") && block.length >= 6) {
            const code = block.slice(3, -3).replace(/^[a-z]+\n/i, "");
            return (
              <pre
                key={`b-${bIdx}`}
                className="mono"
                style={{
                  background: "#1a1a1e",
                  border: "1px solid #303038",
                  borderRadius: 6,
                  padding: "8px 10px",
                  margin: "6px 0",
                  fontSize: 12.5,
                  color: "#e4e4e7",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {code}
              </pre>
            );
          }
          return block.split("\n").map((line, lIdx) => {
            const key = `b-${bIdx}-l-${lIdx}`;
            if (line.startsWith("> ")) {
              return (
                <div
                  key={key}
                  style={{
                    borderLeft: "3px solid #4e5058",
                    paddingLeft: 9,
                    margin: "2px 0",
                    color: "#dcddde",
                  }}
                >
                  {renderInlineMarkdown(line.slice(2), key)}
                </div>
              );
            }
            return (
              <div key={key} style={{ minHeight: line === "" ? 10 : undefined }}>
                {renderInlineMarkdown(line, key)}
              </div>
            );
          });
        })}
    </>
  );
}
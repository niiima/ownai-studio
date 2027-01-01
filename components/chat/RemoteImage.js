import { useState } from "react";

import { ImageIcon } from "lucide-react";

// The website of an address, or null when it is not on another one.
function siteOf(src) {
  try {
    const { protocol, host } = new URL(src, window.location.href);

    return /^https?:$/.test(protocol) && host !== window.location.host
      ? host
      : null;
  } catch {
    return null;
  }
}

/*
 * An image in a message. Its address can hold text from the chat, put
 * there by a file that misleads the model. So nothing is loaded from a
 * website before a click.
 */
export default function RemoteImage({ src, alt, title }) {
  // The address that was clicked, not just that one was: a new answer or an
  // edit can put another image in the same place.
  const [allowed, setAllowed] = useState(null);

  if (!src) return alt || null;

  const site = siteOf(src);

  if (site && allowed !== src) {
    return (
      <button
        type="button"
        // The whole address, to see what it would send.
        title={src}
        className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(event) => {
          // The image can be inside a link.
          event.preventDefault();
          setAllowed(src);
        }}
      >
        <ImageIcon className="size-3.5 shrink-0" />
        <span dir="auto" className="truncate">
          Load image from {site}
          {alt && `: ${alt}`}
        </span>
      </button>
    );
  }

  return (
    <img
      src={src}
      alt={alt || ""}
      title={title}
      referrerPolicy="no-referrer"
    />
  );
}

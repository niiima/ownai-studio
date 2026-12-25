import { useState } from "react";

import {
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  GlobeIcon,
  SearchIcon,
} from "lucide-react";

import { siteOf, summarize } from "../../lib/web/webSteps";

// Only web addresses: they come from outside.
const isWebAddress = (url) => /^https?:\/\//i.test(url || "");

function Source({ title, url }) {
  if (!isWebAddress(url)) return <span dir="auto">{title || url}</span>;

  return (
    <a
      href={url}
      title={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-foreground/90 underline-offset-2 hover:underline"
    >
      <bdi>{title || url}</bdi>
      <span className="ml-1.5 text-muted-foreground">{siteOf(url)}</span>
    </a>
  );
}

function Step({ kind, status, query, engine, sources, url, title, problem }) {
  const Icon = kind === "search" ? SearchIcon : FileTextIcon;

  return (
    <li className="flex gap-2">
      <Icon className="mt-0.5 size-3.5 shrink-0" />

      <div className="min-w-0 wrap-anywhere">
        {kind === "search" ? (
          <>
            <bdi className="text-foreground/90">{query}</bdi>
            {engine && <span className="ml-1.5">{engine}</span>}
          </>
        ) : (
          <Source title={title} url={url} />
        )}

        {status === "running" && <span className="ml-1.5">…</span>}

        {problem && <p className="m-0 text-destructive">{problem}</p>}

        {sources?.length === 0 && <p className="m-0">Nothing found</p>}

        {sources?.length > 0 && (
          <ul className="m-0 mt-1 list-none space-y-1 p-0">
            {sources.map((source) => (
              <li key={source.url}>
                <Source {...source} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/*
 * What the model searched and read for an answer, see WebStepSchema in
 * models/ChatSession.js. Closed until it is clicked.
 */
export default function WebSteps({ steps }) {
  const [isOpen, setIsOpen] = useState(false);

  if (!steps?.length) return null;

  const isRunning = steps.some(({ status }) => status === "running");
  const Chevron = isOpen ? ChevronDownIcon : ChevronRightIcon;

  return (
    <div className="mb-2.5 overflow-hidden rounded-lg bg-muted/40 text-[13px] text-muted-foreground">
      <button
        type="button"
        aria-expanded={isOpen}
        className="flex w-full cursor-pointer items-center gap-[7px] border-0 bg-transparent px-2.5 py-2 text-left font-semibold text-inherit"
        onClick={() => setIsOpen(!isOpen)}
      >
        <Chevron className="size-[15px] shrink-0" />
        <GlobeIcon className="size-3.5 shrink-0" />

        <span
          role="status"
          dir="auto"
          className={`min-w-0 truncate ${isRunning ? "chat-shimmer" : ""}`}
        >
          {summarize(steps)}
        </span>
      </button>

      {isOpen && (
        <ul className="m-0 list-none space-y-2.5 pt-0.5 pr-3 pb-3 pl-8">
          {steps.map((step, index) => (
            <Step key={index} {...step} />
          ))}
        </ul>
      )}
    </div>
  );
}

import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  ArchiveRestoreIcon,
  CircleAlertIcon,
  Columns2Icon,
  CpuIcon,
  PanelLeftIcon,
  UserIcon,
  XIcon,
} from "lucide-react";

import { BsMarkdown } from "react-icons/bs";

import { Button } from "@/components/ui/button";
import {
  Marker,
  MarkerContent,
  MarkerIcon,
} from "@/components/ui/marker";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";

import useContextUse from "../hooks/useContextUse";

import AccountContext from "../context/AccountContext";
import ChatContext from "../context/ChatContext";
import UIContext from "../context/UIContext";

import Logo from "./Logo";
import ProjectIcon from "./Sidebar/ProjectIcon";
import ChatMessage from "./chat/ChatMessage";
import CommandBar from "./chat/CommandBar";
import Composer from "./chat/Composer";
import { LeftOutMark, SummaryMark } from "./chat/ContextMark";

// Keeps one function for the memoized messages.
function useStableCallback(callback) {
  const ref = useRef(callback);

  useEffect(() => {
    ref.current = callback;
  });

  return useCallback((...args) => ref.current(...args), []);
}

function ChatHeader({
  title,
  project,
  engine,
  act,
  onUnarchive,
  isMarkdownEnabled,
  onToggleMarkdown,
  onNewChatBeside,
  onClose,
}) {
  const { aside, setAside, setSettingsOpen } = useContext(UIContext);
  const { roles } = useContext(AccountContext);

  // Nothing for the default one.
  const actName = act && roles.find(({ key }) => key === act)?.name;

  const label = isMarkdownEnabled
    ? "Show plain text"
    : "Show formatted text";

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-3.5">
      <div className="flex min-w-0 items-center gap-2.5">
        {aside === "hidden" && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="show-sidebar"
            title="Show sidebar"
            aria-label="Show sidebar"
            onClick={() => setAside("full")}
          >
            <PanelLeftIcon />
          </Button>
        )}

        <div className="min-w-0">
          <div
            dir="auto"
            className="truncate text-left text-sm font-semibold"
          >
            {title}
          </div>

          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            {project && (
              <>
                <ProjectIcon
                  icon={project.icon}
                  color={project.color}
                  className="size-3 shrink-0"
                />
                <span className="mr-2 truncate">
                  {project.name}
                </span>
              </>
            )}

            {engine && (
              <>
                <CpuIcon className="size-3 shrink-0" />
                <span className="truncate">{engine}</span>
              </>
            )}

            {actName && (
              <button
                type="button"
                className="ml-2 flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-xs text-[var(--app-accent-soft)] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                title="Change it in AI settings"
                onClick={() => setSettingsOpen(true)}
              >
                <UserIcon className="size-3" />
                {actName}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {onUnarchive && (
          <Button
            type="button"
            variant="secondary"
            title="This chat is in the archive. Put it back in your list."
            onClick={onUnarchive}
          >
            <ArchiveRestoreIcon />
            Unarchive
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-pressed={isMarkdownEnabled}
          title={label}
          aria-label={label}
          className="aria-pressed:text-[var(--app-accent-soft)]"
          onClick={onToggleMarkdown}
        >
          <BsMarkdown />
        </Button>

        {onNewChatBeside && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="New chat to the side"
            aria-label="New chat to the side"
            onClick={onNewChatBeside}
          >
            <Columns2Icon />
          </Button>
        )}

        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Close this side"
            aria-label="Close this side"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        )}
      </div>
    </header>
  );
}

function EmptyState({ title, children }) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="max-w-md text-center">
        <Logo className="mx-auto mb-4 h-20 w-auto" />

        <h3 className="text-lg font-bold">{title}</h3>

        <p className="mt-1.5 text-sm text-muted-foreground">
          {children}
        </p>
      </div>
    </div>
  );
}

function Notice({ text, onRetry, onDismiss }) {
  return (
    <Marker role="status" className="items-start">
      <MarkerIcon className="mt-1 text-destructive">
        <CircleAlertIcon />
      </MarkerIcon>

      <MarkerContent className="flex-1 pt-0.5 wrap-anywhere">
        {text}
      </MarkerContent>

      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
        >
          Try again
        </Button>
      )}

      {onDismiss && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Dismiss"
          aria-label="Dismiss"
          onClick={onDismiss}
        >
          <XIcon />
        </Button>
      )}
    </Marker>
  );
}

/*
 * isBusy: this chat is being answered, or its message is being saved.
 * stream: its answer so far.
 * isQueued: another chat was being answered before it.
 * target: { messageId }, the message a search found.
 */
function Conversation({
  pane,
  isFocused,
  drafts,
  target,
  markdown,
  stream: answer,
  isBusy,
  isQueued,
  notice: problem,
  stopping,
  onSend,
  onEdit,
  onRegenerate,
  onDecide,
  onRetry,
  onUndoCompact,
  onCommand,
  onStop,
  onDismissNotice,
}) {
  const { messages, showReasoning } = pane;

  const context = useContextUse(pane);
  const { firstRead } = context.use || {};

  const lastSummary = messages.findLast((message) => message.summary)?._id;

  // Only after an answer: a question still needs its own words.
  const canCompact =
    messages.at(-1)?.role === "assistant" && !messages.at(-1).summary;

  const addFilesRef = useRef(null);

  // How often a project was added to the folder for commands or installed
  // there, and the last one. See CommandBar.
  const [folderChanges, setFolderChanges] = useState({ count: 0, dir: "" });
  const handleFolderChange = (dir) =>
    setFolderChanges(({ count }) => ({ count: count + 1, dir }));

  const [isDropTarget, setIsDropTarget] = useState(false);

  const hasFiles = (event) =>
    event.dataTransfer.types.includes("Files");

  const handleEdit = useStableCallback(onEdit);
  const handleRegenerate = useStableCallback(onRegenerate);
  const handleDecide = useStableCallback(onDecide);

  const replaceFrom = answer?.replaceFrom;

  const visible = useMemo(() => {
    const index = replaceFrom
      ? messages.findIndex(
          (message) => message._id === replaceFrom
        )
      : -1;

    return index === -1 ? messages : messages.slice(0, index);
  }, [messages, replaceFrom]);

  const last = visible[visible.length - 1];

  const hasAnswerText = Boolean(
    answer &&
      (answer.content ||
        answer.web?.length ||
        answer.commands?.length ||
        (answer.reasoning && showReasoning))
  );

  // The saved messages, then what is not saved yet.
  const shown = [...visible];

  if (answer?.edited) {
    shown.push({ role: "user", ...answer.edited });
  }

  if (hasAnswerText) {
    shown.push({
      role: "assistant",
      content: answer.content,
      reasoning: answer.reasoning,
      web: answer.web,
      commands: answer.commands,
    });
  }

  const isEmpty = !last && !answer && !problem;

  // Also after a reload, when the notice itself is gone.
  const isUnanswered =
    !isBusy && !problem && last?.role === "user";

  return (
    <MessageScroller
      target={target}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;

        event.preventDefault();
        setIsDropTarget(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsDropTarget(false);
        }
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;

        event.preventDefault();
        setIsDropTarget(false);
        addFilesRef.current(event.dataTransfer.files);
      }}
    >
      {isDropTarget && (
        <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-ring bg-background/80 text-sm font-medium">
          {pane.runCommands
            ? "Drop images, PDFs, text files or a ZIP of a project here"
            : "Drop images, PDFs or text files here"}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {isEmpty && (
          <div className="absolute inset-0">
            <EmptyState title="What do you want to ask?">
              Choose a model in the message box, then write
              your message.
            </EmptyState>
          </div>
        )}

        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-6">
            {/*
              The key is the place, not the id: an answer keeps it when
              it is saved. With another key it would be drawn anew, its
              open sections would close and the page would jump.
            */}
            {shown.map((message, index) => (
              <Fragment key={index}>
                {firstRead && message._id === firstRead && <LeftOutMark />}

                <ChatMessage
                  message={message}
                  markdown={markdown}
                  showReasoning={showReasoning}
                  isLast={index === visible.length - 1}
                  disabled={isBusy}
                  onEdit={handleEdit}
                  onRegenerate={handleRegenerate}
                  onDecide={handleDecide}
                />

                {message.summary && (
                  <SummaryMark
                    summary={message.summary}
                    markdown={markdown}
                    isCurrent={message._id === lastSummary}
                    onUndo={
                      message._id === lastSummary && !isBusy
                        ? () => onUndoCompact(message._id)
                        : undefined
                    }
                  />
                )}
              </Fragment>
            ))}

            {answer && !hasAnswerText && (
              <Marker role="status">
                <MarkerContent className="chat-shimmer">
                  {answer.isCompacting
                    ? answer.part > 1
                      ? `Compacting this long chat, part ${answer.part}…`
                      : "Compacting this chat…"
                    : answer.isPicture
                    ? "Making a picture. The chat model may have to make room for the image model first, so this can take a few minutes…"
                    : answer.reasoning
                    ? "Thinking…"
                    : isQueued
                      ? "Waiting for the model, which may finish the other answer first…"
                      : "Waiting for the model…"}
                </MarkerContent>
              </Marker>
            )}

            {problem && (
              <Notice
                text={problem.text}
                onRetry={
                  problem.canRetry && !isBusy
                    ? onRetry
                    : undefined
                }
                onDismiss={onDismissNotice}
              />
            )}

            {isUnanswered && (
              <Notice
                text="This message has no answer. It was stopped, or the app closed, before one was written."
                onRetry={onRetry}
              />
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>

        <MessageScrollerButton />
      </div>

      <CommandBar
        pane={pane}
        commands={answer?.commands}
        changes={folderChanges}
        onChanged={handleFolderChange}
      />

      <Composer
        pane={pane}
        drafts={drafts}
        addFilesRef={addFilesRef}
        onProjectAdded={handleFolderChange}
        autoFocus={isFocused}
        isAnswering={Boolean(answer)}
        stopping={stopping}
        isBusy={isBusy}
        context={context}
        canCompact={canCompact}
        onCommand={onCommand}
        onSend={onSend}
        onStop={onStop}
      />
    </MessageScroller>
  );
}

// One chat with its header, messages and controls. pane: see usePane.
export default function ChatComponent({
  pane,
  isFocused,
  onUnarchive,
  onNewChatBeside,
  onClose,
  ...conversation
}) {
  const {
    isMarkdownFormatEnabled,
    setIsMarkdownFormatEnabled,
  } = useContext(ChatContext);

  const { chatId, chat } = pane;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="chat-ui dark flex min-h-0 flex-1 flex-col bg-background">
        <ChatHeader
          title={chat?.title || "New Chat"}
          project={pane.project}
          engine={chat?.currentEngine}
          act={pane.AIstate.act}
          onUnarchive={chat?.archived ? onUnarchive : undefined}
          isMarkdownEnabled={isMarkdownFormatEnabled}
          onToggleMarkdown={() =>
            setIsMarkdownFormatEnabled(
              (previous) => !previous
            )
          }
          onNewChatBeside={onNewChatBeside}
          onClose={onClose}
        />

        <div className="min-h-0 flex-1">
          {pane.isLoading ? (
            <p
              role="status"
              className="p-8 text-center text-sm text-muted-foreground"
            >
              Loading chat…
            </p>
          ) : !chatId ? (
            <EmptyState title="No chat open">
              Press New chat in the sidebar to start one.
            </EmptyState>
          ) : (
            <Conversation
              key={chatId}
              pane={pane}
              isFocused={isFocused}
              markdown={isMarkdownFormatEnabled}
              {...conversation}
            />
          )}
        </div>
      </div>
    </div>
  );
}

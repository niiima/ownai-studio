import {
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  ArrowUpIcon,
  GlobeIcon,
  ImageIcon,
  TerminalIcon,
  PaperclipIcon,
  SquareIcon,
} from "lucide-react";

import { InputGroupButton } from "@/components/ui/input-group";
import { useMessageScroller } from "@/components/ui/message-scroller";

import usePictures from "../../hooks/usePictures";
import useVision, { fetchVision } from "../../hooks/useVision";
import { matchCommands, readCommand } from "../../lib/chat/commands";
import { contextOf, roomForMessages } from "../../lib/chat/contextSize";
import { MAX_FILES } from "../../lib/files/fileRules";
import { importProject, isZipFile } from "../../lib/files/importProject";
import { readFile } from "../../lib/files/readFile";
import {
  canMakePictures,
  pictureModel,
  pictureProblem,
  readPictureRequest,
} from "../../lib/images/pictures";
import { canSeeImages } from "../../lib/llama/vision";
import AccountContext from "../../context/AccountContext";
import ChatContext from "../../context/ChatContext";

import SettingsDialog from "../SettingsDialog";

import CommandMenu, { optionId } from "./CommandMenu";
import ContextBar from "./ContextBar";
import FileList from "./FileList";
import MessageBox from "./MessageBox";
import ModelPicker from "./ModelPicker";
import PictureBar from "./PictureBar";

const EMPTY = { text: "", files: [] };

const isEmpty = ({ text, files }) => !text && !files.length;

// What is wrong with sending these files to this model, if anything.
function fileProblem(files, pane, vision, engines, room) {
  const hasImages = files.some((file) => file.kind === "image");

  if (hasImages && canSeeImages(vision, pane.engine.key) === false) {
    const others = engines
      .filter((engine) => vision[engine.key])
      .map((engine) => engine.name);

    return {
      text: `${pane.engine.name} can't see images. ${
        others.length
          ? `Choose ${others.join(" or ")} as the model to send them.`
          : "Choose another model to send them."
      }`,
      isBlocking: true,
    };
  }

  const tokens = files.reduce(
    (total, file) => total + (file.tokens || 0),
    0
  );

  if (tokens > room) {
    return {
      text: files.some((file) => file.kind === "text")
        ? "This is more than the model can read at once. It will only get the beginning of each file."
        : "These images may be more than the model can take at once.",
    };
  }

  return null;
}

/*
 * drafts: unfinished messages by chat id, each { text, files }. A plain
 * object that outlives this box, which is made anew for every chat.
 * A file that is still being read also has isReading.
 *
 * pane: see usePane.
 * addFilesRef: gets a function that adds a list of files.
 * onProjectAdded: after a ZIP was put into the folder for commands.
 * autoFocus: only in the chat in use, when two are open.
 * context: see useContextUse.
 * canCompact: there is something for /compact to summarize.
 * onCommand: runs { name, argument }, except for web search.
 * isAnswering: this chat is being answered.
 * stopping: after Stop, until it has ended. { problem } when it failed.
 * isBusy: the same as isAnswering, or its message is still being saved.
 */
export default function Composer({
  pane,
  drafts,
  addFilesRef,
  onProjectAdded,
  autoFocus,
  isAnswering,
  stopping,
  isBusy,
  context,
  canCompact,
  onCommand,
  onSend,
  onStop,
}) {
  const { chatId } = pane;
  const { engines } = useContext(ChatContext);

  const [draft, setDraftState] = useState(() => {
    const { text, files } = drafts[chatId] || EMPTY;

    // Nothing waits any more for files that were being read.
    return { text, files: files.filter((file) => !file.isReading) };
  });

  const { isAdmin } = useContext(AccountContext);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Why files were not added.
  const [errors, setErrors] = useState([]);

  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const nextId = useRef(0);
  const { scrollToEnd } = useMessageScroller();

  const { text, files } = draft;
  const isStopping = Boolean(stopping && !stopping.problem);

  const pictures = usePictures(pane.engine.key);
  const hasPictures = canMakePictures(pictures.models);

  // Without an image model, the server says so.
  const isPicture = hasPictures && readPictureRequest(text) !== null;
  const pictureRefusal = isPicture
    ? pictureProblem(files, pictures.models)
    : null;

  const vision = useVision(
    !isPicture && files.some((file) => file.kind === "image"),
    pane.engine.key
  );

  const problem = isPicture
    ? pictureRefusal && { text: pictureRefusal, isBlocking: true }
    : fileProblem(
        files,
        pane,
        vision,
        engines,
        context.use?.room ?? roomForMessages(contextOf(pane)),
      );

  // ==========================================
  // COMMANDS
  // ==========================================

  const menuId = useId();
  const [activeIndex, setActiveIndex] = useState(0);

  // The text for which Escape closed the menu.
  const [closedFor, setClosedFor] = useState(null);

  const commands = text === closedFor ? [] : matchCommands(text, pane.canRunCommands, hasPictures);
  const active = commands[Math.min(activeIndex, commands.length - 1)];

  const startPicture = () => {
    updateDraft(({ text }) => {
      if (readPictureRequest(text) !== null) return { text };

      // What was typed of a command is replaced by it.
      const isCommand = /^\/\S*$/.test(text);

      return { text: `/image ${isCommand ? "" : text}` };
    });
    inputRef.current?.focus();
  };

  const runCommand = ({ name, argument = "" }) => {
    if (name === "image") {
      startPicture();
      return;
    }

    const refusal =
      name === "compact" &&
      (isBusy
        ? "Wait until the answer is finished, then compact the chat."
        : !canCompact && "There is nothing to compact yet.");

    if (refusal) {
      setErrors([refusal]);
      return;
    }

    updateDraft(() => ({ text: "" }));
    setErrors([]);

    if (name === "web") pane.changeWebAccess(!pane.webAccess);
    else if (name === "run") pane.changeRunCommands(!pane.runCommands);
    else onCommand({ name, argument });
  };

  const handleKeyDown = (event) => {
    if (!active || event.nativeEvent.isComposing) return;

    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];

    if (step) {
      setActiveIndex(
        (commands.indexOf(active) + step + commands.length) % commands.length,
      );
    } else if (event.key === "Enter" && !event.shiftKey) {
      runCommand(active);
    } else if (event.key === "Tab" && !event.shiftKey) {
      updateDraft(() => ({ text: `/${active.name} ` }));
    } else if (event.key === "Escape") {
      setClosedFor(text);
    } else {
      return;
    }

    event.preventDefault();
  };

  // What the message adds to the context.
  const draftText = useDeferredValue(text);
  const { count } = context;

  const draftTokens = useMemo(
    () => (readCommand(draftText, pane.canRunCommands) ? 0 : count(draftText)),
    [draftText, count, pane.canRunCommands],
  );

  const draftSize =
    draftTokens + files.reduce((total, file) => total + (file.tokens || 0), 0);

  const isModelGone =
    pane.chat &&
    !engines.some((engine) => engine.key === pane.chat.currentEngine);

  const canSend =
    Boolean(text.trim() || files.length) &&
    !files.some((file) => file.isReading) &&
    !problem?.isBlocking &&
    !(isPicture && !readPictureRequest(text)) &&
    Boolean(pane.engine.key) &&
    !isBusy;

  useEffect(() => {
    drafts[chatId] = draft;
    if (autoFocus) inputRef.current?.focus();
  }, []);

  // change: gets the newest draft, because files are read meanwhile.
  const updateDraft = (change) => {
    drafts[chatId] = {
      ...drafts[chatId],
      ...change(drafts[chatId]),
    };

    setDraftState(drafts[chatId]);
  };

  const addFilesLabel = pane.runCommands
    ? "Add images, PDFs, text files or a ZIP of a project"
    : "Add images, PDFs or text files";

  // A ZIP is not sent to the model. It goes to where commands run.
  const addProject = async (id, file) => {
    if (!pane.runCommands) {
      throw new Error(
        pane.canRunCommands
          ? "A ZIP is added as a project for commands. Turn on commands with the terminal button first."
          : `${file.name}: ZIP files can't be read. Unpack it and add the files you need.`
      );
    }

    const { dir } = await importProject({ file });

    updateDraft((previous) => ({
      files: previous.files.filter((item) => item.id !== id),
      text: `${previous.text}${previous.text.trim() ? "\n" : ""}The project is in the folder ${dir}. `,
    }));
    onProjectAdded(dir);
  };

  const addFiles = async (list) => {
    const chosen = [...list];
    const room = MAX_FILES - drafts[chatId].files.length;

    setErrors(
      chosen.length > room
        ? [`A message can have up to ${MAX_FILES} files.`]
        : []
    );

    const added = chosen.slice(0, Math.max(0, room)).map((source) => ({
      source,
      id: `${Date.now()}-${(nextId.current += 1)}`,
    }));

    updateDraft((previous) => ({
      files: [
        ...previous.files,
        ...added.map(({ id, source }) => ({
          id,
          name: source.name,
          isReading: true,
        })),
      ],
    }));

    inputRef.current?.focus();

    // One at a time: large photos take a lot of memory.
    for (const { id, source } of added) {
      try {
        if (isZipFile(source)) {
          await addProject(id, source);
          continue;
        }

        const { files: read, note } = await readFile(source, {
          // Its own place is free for it, and for a page of a scan.
          room: MAX_FILES - drafts[chatId].files.length + 1,
          seesImages: async () =>
            canSeeImages(
              await fetchVision(pane.engine.key),
              pane.engine.key
            ) !== false,
        });

        // Others may have been added while this one was read.
        updateDraft((previous) => ({
          files: previous.files
            .flatMap((item) =>
              item.id === id
                ? read.map((file, index) => ({ id: `${id}-${index}`, ...file }))
                : item
            )
            .slice(0, MAX_FILES),
        }));

        if (note) setErrors((previous) => [...previous, note]);
      } catch (error) {
        updateDraft((previous) => ({
          files: previous.files.filter((item) => item.id !== id),
        }));

        setErrors((previous) => [...previous, error.message]);
      }
    }
  };

  useEffect(() => {
    addFilesRef.current = addFiles;
  });

  // One of them can ask for commands to be turned on.
  useEffect(() => setErrors([]), [pane.runCommands]);

  const handlePaste = (event) => {
    // Copied text can come with a picture of it, as from Word.
    if (
      !event.clipboardData.files.length ||
      event.clipboardData.getData("text/plain")
    ) {
      return;
    }

    event.preventDefault();
    addFiles(event.clipboardData.files);
  };

  const handleSend = async () => {
    const command = readCommand(text, pane.canRunCommands);

    if (command) {
      runCommand(command);
      return;
    }

    if (!canSend) return;

    updateDraft(() => EMPTY);
    setErrors([]);
    scrollToEnd();

    const sent = await onSend({
      text,
      files: files.map(({ id, ...file }) => file),
    });

    // Give the message back, unless a new one was started.
    if (!sent && isEmpty(drafts[chatId])) updateDraft(() => draft);
  };

  return (
    <div className="shrink-0 px-4 pt-2 pb-4">
      <div className="relative mx-auto w-full max-w-3xl">
        {active && (
          <CommandMenu
            id={menuId}
            commands={commands}
            active={active}
            onPick={runCommand}
          />
        )}

        <MessageBox
          ref={inputRef}
          value={text}
          onChange={(value) => {
            setActiveIndex(0);
            setClosedFor(null);
            updateDraft(() => ({ text: value }));
          }}
          onKeyDown={handleKeyDown}
          onSubmit={handleSend}
          onPaste={handlePaste}
          placeholder="Ask anything, or type / for commands"
          aria-label="Message"
          aria-controls={active ? menuId : undefined}
          aria-activedescendant={
            active ? optionId(menuId, active.name) : undefined
          }
          top={
            (files.length > 0 || isPicture) && (
              <div className="flex min-w-0 flex-col gap-2">
                <FileList
                  files={files}
                  onRemove={(index) =>
                    updateDraft((previous) => ({
                      files: previous.files.filter(
                        (_, item) => item !== index
                      ),
                    }))
                  }
                />

                {isPicture && !pictureRefusal && (
                  <PictureBar
                    isEdit={files.length > 0}
                    models={pictures.models[files.length ? "edit" : "create"]}
                    value={
                      pictureModel(files, pictures.models, pictures.chosen).key
                    }
                    onPick={(key) =>
                      pictures.choose(files.length ? "edit" : "create", key)
                    }
                  />
                )}
              </div>
            )
          }
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            aria-label="Files to add"
            onChange={(event) => {
              addFiles(event.target.files);
              // The same file can be chosen again after removing it.
              event.target.value = "";
            }}
          />

          <InputGroupButton
            size="icon-sm"
            className="-ml-1 rounded-full"
            title={addFilesLabel}
            aria-label={addFilesLabel}
            onClick={() => fileInputRef.current.click()}
          >
            <PaperclipIcon />
          </InputGroupButton>

          <InputGroupButton
            size="icon-sm"
            className="rounded-full aria-pressed:bg-accent aria-pressed:text-[var(--app-accent-soft)]"
            aria-pressed={pane.webAccess}
            title={
              pane.webAccess
                ? "The model can search the web. Click to turn off"
                : "Let the model search the web"
            }
            aria-label="Web search"
            onClick={() => pane.changeWebAccess(!pane.webAccess)}
          >
            <GlobeIcon />
          </InputGroupButton>

          {hasPictures && (
            <InputGroupButton
              size="icon-sm"
              className="rounded-full"
              title="Make a picture"
              aria-label="Make a picture"
              onClick={startPicture}
            >
              <ImageIcon />
            </InputGroupButton>
          )}

          {pane.canRunCommands && (
            <InputGroupButton
              size="icon-sm"
              className="rounded-full aria-pressed:bg-accent aria-pressed:text-[var(--app-accent-soft)]"
              aria-pressed={pane.runCommands}
              title={
                pane.runCommands
                  ? "The model can ask to run commands. Click to turn off"
                  : "Let the model ask to run commands"
              }
              aria-label="Commands"
              onClick={() => pane.changeRunCommands(!pane.runCommands)}
            >
              <TerminalIcon />
            </InputGroupButton>
          )}

          <ModelPicker
            engines={engines}
            value={pane.engine.key}
            onPick={pane.changeEngine}
            // Only an admin adds models.
            onSettings={isAdmin ? () => setIsSettingsOpen(true) : null}
          />

          <div className="ml-auto" />

          <ContextBar
            context={context}
            draft={draftSize}
            onCompact={
              canCompact && !isBusy
                ? () => runCommand({ name: "compact" })
                : undefined
            }
          />

          {isAnswering ? (
            <InputGroupButton
              variant="secondary"
              size="icon-sm"
              className={`shrink-0 rounded-full ${isStopping ? "animate-pulse" : ""}`}
              title={isStopping ? "Stopping…" : "Stop"}
              aria-label={isStopping ? "Stopping…" : "Stop"}
              disabled={isStopping}
              onClick={onStop}
            >
              <SquareIcon className="size-3.5 fill-current" />
            </InputGroupButton>
          ) : (
            <InputGroupButton
              variant="default"
              size="icon-sm"
              className="shrink-0 rounded-full"
              title="Send"
              aria-label="Send"
              disabled={!canSend}
              onClick={handleSend}
            >
              <ArrowUpIcon />
            </InputGroupButton>
          )}
        </MessageBox>

        {/* Outside the box, which moves focus to the text on a click. */}
        {isSettingsOpen && (
          <SettingsDialog
            onAdded={pane.changeEngine}
            onClose={() => setIsSettingsOpen(false)}
          />
        )}

        <div role="status" className="text-xs">
          {stopping?.problem && (
            <p className="m-0 px-3.5 pt-2 text-destructive wrap-anywhere">
              {stopping.problem}
            </p>
          )}

          {errors.map((error, index) => (
            <p
              key={index}
              className="m-0 px-3.5 pt-2 text-destructive wrap-anywhere"
            >
              {error}
            </p>
          ))}

          {isModelGone && (
            <p className="m-0 px-3.5 pt-2 text-muted-foreground wrap-anywhere">
              {pane.engine.key
                ? `${pane.chat.currentEngine} is no longer in your models, so ${pane.engine.name} answers here.`
                : "There is no model. Add one in the model settings."}
            </p>
          )}

          {problem && (
            <p className="m-0 px-3.5 pt-2 text-muted-foreground">
              {problem.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

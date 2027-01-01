# OwnAI Studio

Local chat app: Next.js (Pages Router), React 19, JavaScript, MongoDB through Mongoose, and a llama.cpp server. Read `README.md` for setup and the API, and `CONTRIBUTING.md` for code rules.

## Commands

- `npm run dev`: development server
- `npm test`: tests for `lib/`, with the test runner of Node.js. They need no database or model.
- `npm run build`: production build. There are no lint rules.

GitHub runs both for pull requests, see `.github/workflows/check.yml`.

Do not build in this folder while its dev server is running: both write to `.next`.

## Safety

- The default database, `chatAppDB`, can hold the user's real chats. Test with another `MONGODB_URI`.
- This repository is public. Never commit `.env`, private chats, backups or licensed fonts.

## How it fits together

- `pages/index.js` connects the contexts, `hooks/useChat.js` and the components.
- `context/ChatContext.js`: chats, projects, saving, and which chats are open in the two panes, `a` and `b`. `UIContext.js`: layout, kept in localStorage.
- `hooks/usePane.js` holds one pane's model, generation settings and system prompt. `components/ChatPanes.js` lays the panes out.
- `lib/llama/answers.js` runs one answer per chat on the server and saves it, also when the page is closed. The running ones are in memory. `hooks/useChat.js` shows them, and picks them up again after a reload. Answers are kept by chat id, and can belong to a chat that is not on screen. `lib/chat/draft.js` writes the running answer to `draft` of its chat, and makes a message of it, `cutOff: "interrupted"`, when the app was stopped in the middle.
- `pages/api/generate-chat-completion.js` trims old messages with `lib/chat/buildMessages.js`, then asks the model with `lib/llama/streamAnswer.js`. When the server's context is smaller than the app was told, `lib/llama/streamFitted.js` trims again to the size in its error. An answer that ends without a finish reason or `[DONE]` is a failure, and `cutOff` of a message says why it is not complete.
- `lib/llama/realContext.js` knows the context that a server really has, from its model list or from its error, and the smaller of that and the app's own number is used. `lib/chat/contextUse.js` works out how full it is with the same `fitMessages` as the request, for `components/chat/ContextBar.js`. Load it with `import()`: the tokenizer is large.
- `lib/chat/commands.js` lists the slash commands. `/compact` is a job of `answers.js`, run by `lib/llama/compact.js`. The summary is saved in `summary` of the last message it covers, and `fitMessages` sends it instead of that message and all before it. The messages stay, so it can be undone, and editing one of them drops it.
- `lib/chat/generationSettings.js` has the numbers of the sliders. They are saved with the chat, and another model starts from its own defaults.
- `lib/chat/buildSystemPrompt.js` joins the prompts in this order: the text for every chat, the role, Mode, project instructions, the chat's system prompt, and `commandsNote`, which says whether commands are on in this chat.
- `lib/roles/roles.js` has the built-in roles. What a person changed or added is in `roles` of their `User`, and `/api/auth/me` sends it. A chat saves the key of its role as `act`. A role must be true in every chat, so it may only say "if you can run commands".
- `lib/images/`: images are documents of their own (`models/Image.js`), and a file of a message has an `imageId`. Older messages can still hold the image as `data`, and `addMessage.js` moves it out with the next message. `fillImages` puts the images in what the model reads, only of the messages that fit. Each image belongs to one chat: whatever deletes chats or messages deletes their images. Show one with `imageSource`.
- `lib/images/pictures.js` has the rules for `/image`, which sends the message to an image model. `pictureServer.js` finds it: the image server of the settings (`pictures` of `AppSettings`), or else an image model of the chat model's server. Most image servers don't tell what their models make (`isPlain`), and get the image to change as a form instead of JSON. The text is saved as it was written, so editing and regenerating need nothing of their own. `makePicture.js` takes the place of the chat model in an answer, with an event `file`. `withPictures` in `buildMessages.js` gives pictures of answers to the chat model with the next question, because templates take images only from the user.
- `lib/files/`: images are shrunk in the browser, and `/api/files` reads the text of PDFs and text files. Both are saved in `files` of a message, see `fileRules.js`. `buildMessages.js` adds them to the prompt and cuts long ones. `scannedPages.js` finds the pages of a PDF without text, and the browser makes images of them with `pdfPages.js`, so one PDF can become several files. `pdfLines.js` puts Persian and Arabic lines in reading order.
- `lib/llama/vision.js` asks llama.cpp which models can see images.
- `lib/web/` lets the model search and read pages, in chats with `settings.webAccess`. `lib/llama/streamWithTools.js` runs the tool calls between rounds of `streamFitted.js`, and `streamWithWeb.js` gives it the web tools. `browser.js` drives the installed Chrome or Edge with playwright-core. All its traffic goes through `filterProxy.js`, which refuses private addresses: never open a page around it. `webTools.js` decides which addresses the model may open. `docs/web-search.md` explains searching with and without SearXNG to users: keep it in step with `search.js`. The steps are saved in `web` of a message.
- `lib/commands/` lets the model run commands, in chats of admins with `settings.runCommands`, never together with web search. `commandToolset.js` is the tool, `approvals.js` holds each command in memory until `/api/commands/decide` gets the answer, and also where an admin chose not to be asked (one chat, folder, image and sign-in; paused while the screen is locked), and `docker.js` runs it in a locked-down container: never run a command of the model in another way, and never loosen its options. `folder.js` refuses system folders and the app's own. `gitGuard.js` keeps containers that can write to the folder from changing `.git`, which git on this computer would run: start every new one of them through it. The steps are saved in `commands` of a message, and `buildMessages.js` gives them to the model again as tool calls. `preview.js` runs a target of `previewTargets.js` in the same closed container, read-only. `show_picture` reads a file of the folder (`pictureFile.js`, which follows no links) and needs no approval. `look_at_preview` starts a preview of its own with `withPreview` and takes a screenshot of it, and is approved like a command. Both use `photograph.js`: a hidden browser that reaches only that preview. What the tools show goes to the model as a message of the user, see `streamWithTools.js`, and is saved in `files` of the answer. A preview has no network, so `previewProxy.js` passes each connection in through `docker exec`. It listens on 127.0.0.1 only, and answers only to a random `.localhost` name: cookies ignore ports, so on `localhost` the model's page would get the sign-in of this app. The tests need no Docker.
- Projects in the folder for commands: `importProject.js` of `lib/commands/` writes a ZIP, or that of a GitHub repository, to a new folder. `projectNames.js` refuses names that leave it, and links are never written. `install.js` installs the packages in a container that mounts only that project, after an admin saw the steps. That container has no network either: `relay.js` passes its connections through its input and output to `filterProxy.js`, which refuses private addresses. Never give it a Docker network. `folderLock.js` keeps commands and these changes apart. A preview is read-only, so `CACHES` of `preview.js` lists the folders that tools write to, and each gets one in memory.
- `lib/auth/withUser.js` wraps every API route: it checks the sign-in, and gives the route `req.user`. Every query for chats or projects needs `owner: req.user._id`. `adminOnly` limits a route or some of its methods to admins. `accounts.js` makes accounts: the first is the admin, only from this computer, and gets what has no owner. `components/account/AccountGate.js` shows the sign-in page around the whole app.
- The screen lock: `lib/auth/lock.js` has the rules. The lock belongs to the session, and `withUser` answers 423 `locked`. Requests that change something count as use, GET does not: a request that the page sends by itself must be a GET, or the screen never locks. `hooks/useScreenLock.js` reports use and notices the time. `AccountGate` takes the app off the page while locked, and `kept` of `AccountContext` holds what has to be there again.
- `Dockerfile` and `docker-compose.yml` run the app with its own MongoDB. `lib/docker.js` has what differs there: which address is this computer, and what `127.0.0.1` means for a model server. `PUBLISHED_ON` must be the address in `ports`, or others could make the first account. Every new connection to an address that the person wrote needs `fromHere`.
- `lib/db/sendError.js` answers failed chat and project requests, with a code when MongoDB cannot be reached. `components/ConnectionProblem.js` shows that.
- `lib/projects/deleteProject.js` deletes a project with its chats, and `projectDeletion.js` checks what the person confirmed, in the browser and on the server.
- `lib/backup/` makes and restores backups, with one document on each line, because all of it can be longer than a text of JavaScript can be. It copies documents as they are, so new schema fields need no change there.
- `lib/claude/` imports a claude.ai export. The browser reads the ZIP and converts the chats, and `importChats.js` saves them on the server. `source` on a chat or project prevents duplicates. The export format is not documented by Anthropic.
- `lib/chat/searchPattern.js` makes the pattern for searching titles in the browser and messages in MongoDB. It treats Persian and Arabic letters alike.
- `model/` holds the built-in model list. Models added in the app are in MongoDB (`models/LlamaModel.js`), and `engines` of `ChatContext` has both. A model can have its own server, and the settings can replace `LLAMA_CPP_URL`, see `lib/llama/serverOfModel.js`.
- `models/` holds the Mongoose schemas.

## Easy to get wrong

- Restart the dev server after a schema change, or Mongoose drops the new fields without an error.
- `key` in `model/model.js` must match the model's id in llama.cpp. `maxTokens` there is the context size, not the reply limit.
- `SettingsSidebar` stays mounted while closed. Unmounting it resets the generation settings.
- Tailwind runs without its global reset. shadcn parts need the `chat-ui dark` wrapper.
- `next dev` covers the page for every `console.error`. Use `logError` for errors that the person is told about.
- User and model text needs `dir="auto"`.
- `styles/fonts.css` lists the fonts in `public/fonts`. IRANSans, for Persian and Arabic, is ignored by git because it may not be free to share. The app must look right without it, with Vazirmatn.
- Files in `lib/` that tests import need the `.js` ending in their own imports. Next.js works without it, Node.js does not.
- Lock files are ignored by git on purpose, so GitHub installs with `npm install`, not `npm ci`.

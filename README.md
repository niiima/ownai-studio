# OwnAI Studio

**English** | [فارسی](README.fa.md)

A self-hosted chat app for local language models. It runs on **Next.js** and **React**, stores chats in **MongoDB**, and gets its answers from a **llama.cpp** server.

![A local model builds a small habit tracker, asks before each command, and the app opens in the preview](docs/images/demo.gif)

*Gemma 4 26B, running on a home computer, builds a small app, and **Preview** opens it. The waiting is sped up: this took about three minutes.*

> **Status:** in active development. It is meant for use on your own computer, or on a network you trust. See [Security](#security).

## Features

**Chat**

- Answers stream in as the model writes them. You can stop one, regenerate the last one, or edit a message and send it again. Resending replaces everything after that message.
- Send images, PDFs and text files with a message: choose them, paste them, or drop them on the chat. See [Files](#files).
- Make pictures with an image server on your own computer. This is optional. The chat model can talk about them afterwards. See [Make pictures](#make-pictures).
- A bar in the message box shows how full the model's context is, and `/compact` makes room in a long chat. See [Long chats](#long-chats).
- The model can search the web and read pages while it answers. The globe in the message box turns this on for a chat. See [Web search](#web-search).
- The model can run commands in one folder that you choose. Each one waits until you approve it. You can also approve them all, for an answer or a chat. See [Run commands](#run-commands).
- Open the website or Node.js app that it made with one click. See [Preview](#preview).
- See the charts and drawings that it makes there in the chat, and let it look at its own website to correct the design. See [Pictures](#pictures-from-commands).
- Add a project from a ZIP or from GitHub, install its packages in a container, and open it. See [Projects from a ZIP or GitHub](#projects-from-a-zip-or-github).
- Markdown with tables, highlighted code and copy buttons, or plain text.
- The model's reasoning, when it sends any, can be shown or hidden.
- Persian and other right-to-left text is detected per message.
- In long chats, the oldest messages are left out of the request so that it fits the model's context. They stay saved.

**Two chats side by side**

![Two chats next to each other, with projects and chats in the sidebar](docs/images/two-chats.png)

- Open a second chat next to the first, from the chat's header or from the sidebar. Each side has its own message box, model and settings.
- Drag the divider to resize them. In a narrow window, tabs switch between the two.
- Both can be asked at once. If your llama.cpp server handles one request at a time, the second answer waits for the first.

**Organizing**

- Projects group chats and have an icon, a color and shared instructions. In the sidebar each project opens to show its chats, above the chats without a project.
- Pin, rename, archive, delete, or move a chat to a project.
- Deleting a project deletes its chats too. The app first says how many there are and asks for the project's name.
- Chats are grouped by date. `Ctrl+K` (`Cmd+K` on a Mac) searches their titles and every message, and opens a chat at the message it found.
- Import your chats from Claude. See [Import from Claude](#import-from-claude).
- Back up all chats and projects as one file, and restore them from it. See [Backup and restore](#backup-and-restore).

**Accounts**

- Everyone signs in and has their own chats and projects. An admin approves each new account. See [Accounts](#accounts).
- A PIN can lock the screen when you are away. See [Screen lock](#screen-lock).

**Settings**

- A model, a system prompt, a role, a Mode preset, and generation settings for each chat.
- Read and change the text of each role, or add your own, under **Settings**, **Roles**. **Every chat** there is what the model is always told, such as that it runs on your computer. The roles are yours only, and are not in a backup.
- Both sidebars can be resized or hidden. The left one can also shrink to a slim strip of icons.

## Quick start

With [Docker](#docker), you need only Docker and llama.cpp. Without it, you need:

- [Node.js](https://nodejs.org/) 22.12 or later
- [MongoDB](https://www.mongodb.com/docs/manual/installation/), running locally or reachable by URL
- [llama.cpp](https://github.com/ggml-org/llama.cpp) and at least one GGUF model

### 1. Install

```bash
git clone https://github.com/niiima/ownai-studio.git
cd ownai-studio
npm install
```

pnpm works too.

### 2. Configure

Copy `.env.example` to `.env` and change the values if yours differ.

| Variable | Required | Meaning |
| --- | --- | --- |
| `LLAMA_CPP_URL` | Yes | Address of the default llama.cpp server, without `/v1` |
| `MONGODB_URI` | No | Defaults to `mongodb://127.0.0.1:27017/chatAppDB` |
| `BRAVE_SEARCH_API_KEY` | No | Searches the whole web with Brave. See [Web search](#web-search) |
| `SEARXNG_URL` | No | Searches the whole web with your own SearXNG server. See [the guide](docs/web-search.md) |
| `WEB_BROWSER_PATH` | No | A Chromium-based browser to read pages with. Defaults to the installed Chrome or Edge |
| `ALLOWED_HOSTS` | No | Other names to open the app under, see [Security](#security) |

### 3. Start llama.cpp

For example, to serve every model in a folder:

```bash
llama serve --models-dir "/path/to/models" --jinja --host 127.0.0.1 --port 8080 -c 256000 --reasoning-format deepseek
```

Add the GPU and cache options that suit your hardware. `--reasoning-format deepseek` lets the app separate reasoning from the answer.

### 4. Add your model

In the app, press the **Settings** button at the bottom of the sidebar's icons, or choose **Model settings…** in the model menu of the message box. There you can set your default server, if it is not the one in `.env`. To add a model, enter the address or port of its server, or leave it empty for the default one, press **Find models** and add yours. For a server that does not list its models, add one by hand with its id. These models are saved in the database.

You can also list a model in [`model/model.js`](model/model.js), which lets you set all its defaults:

```js
{
  id: 6,                  // unique
  name: "My model",       // shown in the menu
  key: "my-model-Q4_K_M", // the model's id in llama.cpp
  maxTokens: 256000,        // context size, no larger than the server's -c
  max_response_tokens: 4096,
  temperature: 0.7,
  top_p: 0.95,
  top_k: 40,
}
```

`http://127.0.0.1:8080/v1/models` lists the ids that your server knows.

### 5. Run

```bash
npm run dev
```

Open <http://localhost:3000> and make your account. The first one is the [admin](#accounts). Then press **New chat**, and choose your model in the message box.

For a production build, run `npm run build` and then `npm start`.

## Docker

Docker runs the app with its own MongoDB and a browser for reading web pages, so you don't install Node.js, MongoDB or Chrome. llama.cpp runs outside Docker, as in [step 3](#3-start-llamacpp), so that it can use your graphics card.

Get [Docker](https://docs.docker.com/get-started/get-docker/), start it, and run this in the folder of the app:

```bash
docker compose up -d
```

The first time takes some minutes, or longer on a slow connection, and about 6 GB of disk space. Then open <http://localhost:3000> and make your account.

| To | Run |
| --- | --- |
| Stop it. Your chats stay | `docker compose down` |
| Update it, after `git pull` | `docker compose up -d --build` |
| See what went wrong | `docker compose logs app` |
| Set a new password | `docker compose exec app npm run reset-password -- "Sara" --apply` |

**Settings.** You need no `.env`. If there is one, these values are used: `LLAMA_CPP_URL`, `BRAVE_SEARCH_API_KEY`, `SEARXNG_URL`, `ALLOWED_HOSTS`, and `APP_PORT` for another port than 3000. `MONGODB_URI` is not. Run `docker compose up -d` after a change, with `--build` if you changed `ALLOWED_HOSTS`.

**The model server.** Write its address as you do without Docker, such as `http://127.0.0.1:8080`. The app knows that this means your computer and not the container. On Linux without Docker Desktop, a server that listens only on `127.0.0.1` can't be reached from a container: start llama.cpp with `--host 172.17.0.1`, the address of your computer in Docker, or the one that `ip addr show docker0` shows. SearXNG needs [one more line](docs/web-search.md#set-up-searxng) there.

**Your chats** are in the Docker volume `ownai-studio_chats`. `docker compose down -v` deletes them for good. The database is separate from a MongoDB that you already use. To bring chats from there, use [Back up and Restore](#backup-and-restore).

**Other devices** can't open the app. To change that, allow it under **Settings**, **Users**, add `APP_ADDRESS=0.0.0.0` to `.env`, and run `docker compose up -d`. Make the first account before that: it can only be made while the app is closed to the network. Read [Security](#security) first.

## How it works

```text
Browser ── Next.js API routes ──┬── MongoDB    chats, messages, projects
                                ├── llama.cpp  /v1/chat/completions
                                ├── the web    only for chats with web search on
                                └── Docker     only for commands, packages and previews that an admin starts
```

| Path | Contents |
| --- | --- |
| `pages/index.js` | The only page. Connects the state to the components |
| `pages/api/` | API routes |
| `components/chat/`, `Sidebar/`, `Settings/` | The three areas of the screen |
| `components/account/` | Signing in, and the locked screen |
| `components/ui/` | Shared building blocks, based on shadcn |
| `components/ChatPanes.js` | Shows one chat, or two side by side |
| `context/` | Shared state: chats and projects, layout |
| `hooks/useChat.js` | Sending, stopping, regenerating and editing |
| `hooks/usePane.js` | The model and settings of one side |
| `lib/` | What works without React: prompts, answers, accounts, web search, commands, backups |
| `model/model.js` | The list of models |
| `models/` | Mongoose schemas |
| `styles/` | Tailwind, global styles and theme |
| `tests/` | Tests for `lib/`, run with `npm test` |

### API

| Route | Methods | Purpose |
| --- | --- | --- |
| `/api/auth/me` | GET | Who is signed in, or whether the app still has to be set up |
| `/api/auth/sign-up` | POST | Ask for an account. The first one is the admin |
| `/api/auth/sign-in`, `/api/auth/sign-out` | POST | Sign in or out |
| `/api/auth/password` | POST | Change your own password |
| `/api/auth/lock` | POST, PUT, DELETE | Lock the screen now, set the PIN and the minutes, or turn the lock off |
| `/api/auth/unlock` | POST | Unlock with `{ pin }` or the account password, `{ password }` |
| `/api/auth/active` | POST | Tell the server that the person is using the app |
| `/api/users` | GET | List the users. Admins only |
| `/api/users/:userId` | PATCH | `{ action }`: `approve`, `decline`, `block`, `unblock`, `makeAdmin` or `makeUser`. Admins only |
| `/api/chats` | GET, POST | List or create chats |
| `/api/chats/search?q=` | GET | Find chats by the text of their messages |
| `/api/chats/:chatId` | GET, PATCH, DELETE | Read, change or delete a chat |
| `/api/chats/:chatId/messages` | GET, POST | Read or save messages. `replaceFrom` first removes that message and all later ones |
| `/api/chats/:chatId/summary?messageId=` | DELETE | Undo `/compact`, so that the model reads the messages again |
| `/api/projects` | GET, POST | List or create projects |
| `/api/projects/:projectId` | PATCH, DELETE | Change a project, or delete it with its chats. DELETE needs `{ name, chatCount }`: its name, and how many chats it has |
| `/api/generate-chat-completion` | POST, GET, DELETE | Start, follow or stop the answer or the summary of a chat |
| `/api/commands/decide` | POST | `{ chatId, id, approve, always }`: approve or deny a command that is waiting. `always` is `"answer"` or `"chat"`, to approve the next ones too. Admins only, in their own chats |
| `/api/commands/always?chatId=` | GET, DELETE | Whether the commands of a chat run without asking, and asking again. Admins only, in their own chats |
| `/api/commands/preview` | GET, POST, DELETE | What can be previewed and what runs, start `{ dir }`, and stop. Admins only, on the computer that runs the app |
| `/api/commands/import?name=` | POST | Add a project to the folder: a ZIP as the body, or `{ link }` to a public GitHub repository. Admins only, on the computer that runs the app |
| `/api/commands/install` | GET, POST, DELETE | What can be installed and what runs, start `{ dir, steps }`, and stop. Admins only, on the computer that runs the app |
| `/api/commands/check` | GET | Whether Docker is ready to run commands. Admins only |
| `/api/files` | POST | Read the text in a PDF or text file. Nothing is saved |
| `/api/settings` | GET, PUT | The model server, the image server, the network access and the commands. Admins only |
| `/api/models` | GET, POST | List the models that were added in the app, or add one. Only admins can add |
| `/api/models/:modelId` | DELETE | Remove an added model. Admins only |
| `/api/models/detect` | POST | The models that the server at `{ address }` has. Admins only |
| `/api/context` | GET, DELETE | The real context size of a model, or forget it |
| `/api/images/:id` | GET | An image of one of your messages |
| `/api/vision` | GET | Which models can see images |
| `/api/pictures?model=` | GET | The image models for a chat with this model |
| `/api/pictures/check` | POST | Whether an image server answers at `{ address }`, and its models. Admins only |
| `/api/import/claude` | POST | Add chats and projects that were read from a Claude export |
| `/api/roles` | PUT, DELETE | Change or add one of your roles, or bring back its original text |
| `/api/backup` | GET, POST | Download a backup, or add what is missing from one |

The answer is a stream with one JSON object per line:

```json
{"type":"start","job":{"type":"answer"},"reasoning":"","content":""}
{"type":"reasoning","content":"The user wants"}
{"type":"web","step":{"id":1,"kind":"search","query":"tea","status":"running"}}
{"type":"content","content":"Hello"}
{"type":"saved","message":{},"chat":{}}
{"type":"done","notice":null}
```

The server saves the answer, so it is not lost when the page is reloaded or closed. When the app itself is stopped, what was written so far is kept and marked as interrupted, and **Try again** writes it anew. `GET` with `?chatId=` follows an answer that is being written, and `DELETE` stops it.

## Files

- **Images** need a model that can see them. llama.cpp must load it with its matching `mmproj` file, see [the llama.cpp docs](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md). The app asks the server which models can, and tells you when the chosen one can't. Images are made smaller before they are saved, and lose hidden details such as where a photo was taken.
- **PDFs and text files**, such as code, CSV and Markdown, work with every model, because only their text is sent. Save a Word document as PDF first.
- **Scanned PDFs** need a model that can see images. Pages without text become images by themselves, one for each page, and empty pages are left out. A PDF with text and scans is sent as both. Each scanned page counts as a file, so split a scan of more than 10 pages and send the parts in several messages.

A file must fit in the model's context, together with the chat and the answer. Of a longer file, the model gets only the beginning, and the message box says so.

A message can have up to 10 files. Backups include them, and deleting the chat deletes them. Images are saved apart from their chat, so a chat can have as many as you like. Its text, with that of its files, can be about 15 MB. Images in chats from before this change move out of the chat with its next message.

## Make pictures

This is optional. llama.cpp can't make pictures, so it needs a second server with an image model, see [Set up an image server](#set-up-an-image-server). Without one, the app shows nothing of this.

- Press the picture button in the message box, or write `/image a red boat at sunset`. Add `16:9`, `9:16`, `4:3`, `3:4`, `3:2` or `2:3` at the end for another shape than a square.
- To change a picture, attach it and write what to change, such as `/image make it night`. This needs a model that edits images.
- Afterwards you can go on with the chat model. One that can see images gets the picture, and another only what you asked for.

A picture can take some minutes, above all when the chat model has to leave the graphics card first. **Stop** works meanwhile.

### Set up an image server

Any server with the OpenAI route `/v1/images/generations` works, if it needs no key. A free one is `sd-server` of [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp), which is used much like the server of llama.cpp. With the model Z-Image-Turbo:

1. Download `sd-server` for your system from [its releases](https://github.com/leejet/stable-diffusion.cpp/releases), and unpack it. For an NVIDIA card on Windows, take the CUDA version, and unpack the `cudart` file of the same release into the same folder. The Vulkan version is for other cards.
2. Download these three files into that folder, about 7 GB together:
   - [`z_image_turbo-Q4_K.gguf`](https://huggingface.co/leejet/Z-Image-Turbo-GGUF), the image model
   - [`Qwen3-4B-Instruct-2507-Q4_K_M.gguf`](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF), which reads your text
   - [`ae.safetensors`](https://huggingface.co/Comfy-Org/z_image_turbo/tree/main/split_files/vae), which turns the result into a picture
3. Start it in that folder. On Linux and macOS, write `./sd-server`:

   ```powershell
   .\sd-server.exe --diffusion-model z_image_turbo-Q4_K.gguf --llm Qwen3-4B-Instruct-2507-Q4_K_M.gguf --vae ae.safetensors --cfg-scale 1.0 --steps 8 --offload-to-cpu --diffusion-fa --listen-port 8090
   ```

4. In the app, an admin opens **Settings**, writes `127.0.0.1:8090` under **Pictures** and presses **Save**. The app checks the server and says what is wrong, if anything.

**Graphics card:** according to [its documentation](https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/z_image.md), Z-Image works with 4 GB of graphics memory or even less, because the parts that are not in use wait in the normal memory. More makes it faster. The chat model usually fills the graphics card too. If there is no room for both, stop the chat server while you make pictures, or give it fewer layers with `-ngl`.

**Changing pictures** needs a model made for it, such as [FLUX.2 Klein 4B](https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/flux2.md). Turn on **This model can also change images** only for such a model. Z-Image-Turbo only makes new ones.

**Other servers:**

- [KoboldCpp](https://github.com/LostRuins/koboldcpp), on port 5001, with an image model loaded.
- [LocalAI](https://localai.io). It can have many models, so write the name of the image model in **Image model**.
- ComfyUI has an API of its own, and needs a program in between that offers the OpenAI routes.

If your model server makes pictures itself, such as a gateway in front of llama.cpp and ComfyUI, you don't have to set anything. The app uses the models in its `/v1/models` with `"image"` in `architecture.output_modalities`. With `"image"` in `input_modalities` too, a model is for changing pictures.

The app sends `POST /v1/images/generations` with `model`, `prompt` and `size`, and expects `data[0].b64_json`. To change a picture it sends `POST /v1/images/edits`: as a form with the file in `image`, or, to a server that tells what its models make, as JSON with `image` in base64.

## Long chats

The bar in the message box shows how much of the room for messages is used. Click it for the details. When a chat is too long, the oldest messages are no longer sent, and a line in the chat shows where that starts. The numbers are estimates.

Type `/` in the message box for the commands:

| Command | What it does |
| --- | --- |
| `/compact` | The model summarizes the chat, and from then on reads the summary instead of the messages before it. Add what matters most to you, such as `/compact keep the prices` |
| `/image` | Makes a picture of what you write after it. Only with an image server, see [Make pictures](#make-pictures) |
| `/new` | Starts a new chat |
| `/web` | Turns web search on or off in this chat |
| `/run` | Turns commands on or off in this chat. Only for admins, when commands are turned on in the settings |

`/compact` deletes nothing. The messages stay in the chat, you can read the summary, and **Undo** makes the model read the messages again.

The context size comes from the model server when it tells it, or from its error the first time that a chat is too long. If you start the server with a larger context later, click **Check again** in the details of the bar. A high `max_response_tokens` leaves less room for messages, up to half of the context.

## Web search

Press the globe in the message box to let the model search the web and read pages in that chat. It is off in a new chat. Above the answer you can see what the model searched for and which pages it opened, with links. The model needs tool calling: start llama.cpp with `--jinja`, and use a model that supports it.

**Searching.** Without any setup, the app searches only Wikipedia and Stack Overflow. For the whole web, set one of these in `.env` and restart the app:

- `BRAVE_SEARCH_API_KEY`: a key for the [Brave Search API](https://api-dashboard.search.brave.com/). It is a paid service with a monthly free credit, and asks for a card.
- `SEARXNG_URL`: the address of a [SearXNG](https://docs.searxng.org/) server that you run, with `json` added to `search.formats` in its settings. It is free, and has to be running while you search.

[Web search, with and without SearXNG](docs/web-search.md) explains the difference, how to set up SearXNG, and how to compare the two.

**Reading.** Pages open in a hidden Chrome or Edge on the computer that runs the app, without your profile, cookies or sign-ins. The model can only open addresses that came from a search, from a page it read, or from your own messages. Your own network and this computer are blocked. Long pages are read in parts, and shortened to fit the model's context.

A web page can contain false information, or text that tries to give the model orders. Check the sources of what matters.

## Run commands

The model can ask to run a command, such as listing files, running a script or changing a file. It is off until an admin sets it up:

1. Install [Docker](https://docs.docker.com/get-started/get-docker/) and start it.
2. Download the image that the commands run in: `docker pull node:24-bookworm-slim`. It has Node.js and the usual Linux tools, but not git or Python. You can name another image in the settings.
3. Under **Settings**, **Commands**, enter a folder and press **Turn on**. Use a folder made for this, or one that you have a copy of. This works only on the computer that runs the app.
4. Press the terminal button in the message box, in each chat that may use it.

Only admins can use commands, and only in their own chats. They don't work when the app itself runs in [Docker](#docker).

The model needs tool calling, as for web search.

To have it build something in the folder, choose the role **Sandbox Builder** in the AI settings of the chat.

Each command is shown before it runs, with **Approve** and **Deny**. Nothing runs until you approve it, unless you chose **Always approve**, also when you close the page. A command that nobody decides about within 30 minutes does not run. What ran, and what it printed, is saved in the chat.

**Always approve** runs this command and the next ones without asking:

- **This answer**: until the answer ends.
- **This chat**: until you press **Ask again** above the message box, turn commands off in the chat, sign out, or restart the app. Changing the command settings ends it too. It never counts for another chat.

While the screen is locked, the next command waits for your approval. After you unlock the screen and approve it, the ones after it run without asking again. Each command and its output is still shown and saved, marked as approved automatically. With this on, the model can change and delete files in the folder before you have read the command, so keep a copy of what matters.

**Stop** works at any time: while the model writes, while a command waits for you, and while one runs. Changes that a command had already made stay.

An approved command runs in a new Docker container, which is removed afterwards. It has no internet, limited memory and time, and sees only the folder that you chose. Keep in mind:

- It can read, change and delete **everything in that folder**, and there is no undo. Read the command before you approve it.
- It can leave files there that do harm when **you** run or open them later, such as a script or a git hook. Check what changed first.
- Files and web pages can contain text that tries to give the model orders. That is why commands and web search can't be on together in a chat.

### Projects from a ZIP or GitHub

With commands on in a chat, you can add a project to the folder:

1. Attach a ZIP to the message box or drop it on the chat, or press **Add project** and enter the link of a public GitHub repository. The project gets a new folder of its own, and nothing of it runs yet.
2. Press **Install packages**. It shows what will run, such as `npm install` and `npm run build`, and starts when you press **Install**. Large projects take some minutes, and it is ended after 15.
3. Press **Preview**, or ask the model about the project.

Node.js projects with npm, pnpm or Yarn work. Private repositories, other Git sites, submodules and projects in other languages don't. A ZIP can be up to 200 MB, and 1 GB unpacked. Links, Git data and `node_modules` in it are left out.

Installing runs code of the project and its packages. It runs in a container that sees only that project, and reaches the internet but not this computer or your network. It can read and send everything in the project, so take passwords and keys out first. Only install projects that you trust that far.

### Preview

![The finished answer, with the preview of the app running above the message box](docs/images/build-an-app.png)

When there is a website or a Node.js app in the folder, or in a folder right inside it, **Preview** above the message box runs it and opens it in a new tab. It looks for a start script in `package.json`, then for `app.js`, `server.js`, `index.js` or `main.js`, and then for `index.html`. Once its packages are installed, it also uses the `preview` and `dev` scripts of tools such as Vite.

The preview runs in a container like the commands, without internet, and can't change your files. Only this computer can open it. It ends when you press **Stop**, when you close OwnAI Studio, or after an hour, and it goes on while the screen is locked. Stop it and start it again to see changes in a server. There is one preview at a time.

A project that needs the internet, a database or another server does not work in the preview, and neither does one that saves files in its own folder, such as uploads or an SQLite database. Next.js works after **Install packages** has built it.

The page itself runs in your browser, where it can reach the internet. Don't type passwords into it.

### Pictures from commands

With commands on, the model can also:

- **Show a picture** from the folder below its answer, such as a chart that a script made. PNG, JPEG, SVG, WebP, GIF and BMP files of up to 20 MB work. This needs no approval: it only reads a file in the folder that you chose, and runs nothing.
- **Look at the website or app it made**, as on a computer or a phone, and correct what is wrong. Only models that can see images are offered this. It starts the app like **Preview** does, so you approve it like a command, and **Always approve** counts for it too. Your own preview goes on.

For screenshots, and for pictures other than small PNG and JPEG files, the app uses the installed Chrome or Edge, hidden, as for [web search](docs/web-search.md). This browser reaches only the preview, not the internet or your network, so a page that loads fonts or scripts from other sites looks different in the screenshot.

An answer keeps its last 10 pictures. They are saved with the chat.

## Backup and restore

**Back up chats**, below the chat list, downloads every chat, project and added model as one JSON file named `ownai-backup-<date>.json`. Archived chats are included. Keep a copy on another drive. The file is not encrypted, so store it like the chats themselves, and never add it to git.

**Restore** reads such a file and adds the chats and projects that are missing. That includes ones you deleted after the backup. It never changes or removes what you have now, which means:

- To go back to an older version of a chat, delete the chat first, then restore.
- If you deleted a project, restoring brings it back with the chats that were in it.

It also works on another computer or with an empty database.

## Import from Claude

1. In Claude, [export your data](https://support.claude.com/en/articles/9450526-export-your-claude-data). The download link comes by email and expires after 24 hours.
2. Click **Import Claude chats**, below the chat list, and choose the ZIP. If the export came in parts, choose all of them together. The JSON files inside also work.

Titles, dates, messages, Claude's thinking, and projects with their instructions carry over. Artifacts become code blocks. Uploaded files are not in the export, so only their names are shown. Where a chat was edited or an answer was regenerated, the latest version is imported.

You can import a newer export later. New chats are added and changed ones are updated, but a chat you continued here is left as it is.

A long chat may not fit in your model's context. When you continue it, the model sees only the most recent part.

An export holds private chats, so never add it to git.

## Troubleshooting

**No answer arrives.** Open `http://127.0.0.1:8080/v1/models`. If it fails, fix llama.cpp first. If it works, check `LLAMA_CPP_URL`, and that the model's `key` matches an id in that list. Restart the app after changing `.env`.

**Chats do not load or save.** The app says so when it cannot reach MongoDB, and goes on by itself once it can. On Windows, start **MongoDB Server** in `services.msc`. If it does not start, or stops again, check that the disk is not full. If MongoDB does run, check `MONGODB_URI`.

**A new database field is not saved.** Restart the dev server. Mongoose keeps the old schema until then.

**Reasoning does not appear.** Turn on both **Thinking** and **Show reasoning**, start llama.cpp with `--reasoning-format deepseek`, and use a model that supports reasoning.

**A command or a preview does not start.** Check that Docker is running, and that you downloaded the image, see [Run commands](#run-commands). If a preview says that a package is missing, press **Install packages** first.

**An answer is marked as interrupted.** The app was stopped while the model wrote. What was written is kept. Press **Try again** below it for a new answer.

## Accounts

Everyone signs in with a name and a password. The first account is the admin, and can only be made on the computer that runs the app. It gets the chats and projects that are already there. Everyone after that asks for an account, and waits until an admin approves it under **Settings**, **Users**. There an admin can also block someone, or make them an admin.

Each user sees only their own chats and projects, and a backup holds only those. Admins choose the model servers and the users. They do not see the chats of others in the app, but whoever can open the database or the computer can read everything.

If someone forgets their password, run this on the computer that runs the app. It shows what it would do, and does it when you add `--apply`:

```bash
npm run reset-password -- "Sara"
```

### Screen lock

To lock the app when you are away, set a PIN under **Settings**, **Screen lock**. The app then locks after some minutes without use, 5 unless you choose another number, in every tab of that browser. While it is locked, the server gives out no chats, and answers that are being written continue. After five wrong PINs, or when you forgot it, your account password unlocks the app. An unsent message is still there afterwards, but a file you had added to it, or a message you were editing, is not.

## Security

The app opens only on the computer it runs on. Do not expose the app, MongoDB or llama.cpp to the internet.

To use it from other devices on a network that you trust, an admin allows it under **Settings**, **Users**, and you start it with `npm run start:network`. Then open the IP address of this computer. Passwords and chats are not encrypted on the way, unless you put the app behind HTTPS. To use a name instead, such as `my-pc.local`, add it to `ALLOWED_HOSTS` in `.env`, separated by commas, and build again.

An image from a website, in a message, loads only after you click it. Its address could carry text from your chat.

Chats go only to your MongoDB and llama.cpp servers. With web search on, the model's search words also go to the search service, and the sites it opens see your internet address. Commands that the model asks for run only after an admin approves them, one by one or for a whole chat, in a container without internet, see [Run commands](#run-commands). Adding a project from a link downloads it from GitHub, and installing its packages gives that container internet, see [Projects from a ZIP or GitHub](#projects-from-a-zip-or-github). The fonts are part of the app, so the page loads nothing from other sites for them.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

Ideas that are not built yet: chat import from apps other than Claude.

## Copyright & Attribution

OwnAI Studio is an independent open-source project developed and maintained by [Niv Net](https://nivnet.ir).

Copyright © 2023-2027 Niv Net.

Licensed under the [MIT License](LICENSE).

You are welcome to use, modify, and distribute this software under the terms of the license. Please retain the original copyright notice and license in all copies or substantial portions of the software.

The fonts in `public/fonts` have the SIL Open Font License, see `public/fonts/licenses`.

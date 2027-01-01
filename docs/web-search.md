# Web search, with and without SearXNG

The globe in the message box lets the model search the web and read pages in a chat. This guide explains where it searches, how to set up SearXNG, and how to compare the two.

## The difference

| | Without SearXNG | With SearXNG |
| --- | --- | --- |
| Searches | Wikipedia, and Stack Overflow for questions that are not in Persian or Arabic | The whole web, through search engines such as Google and DuckDuckGo |
| Good for | Well-known facts, history, people, programming | News, prices, weather, shops, new versions, small websites |
| Setup | None | A small server on your computer, in Docker |
| Has to be running | Nothing | SearXNG |
| Cost | Free | Free |
| Limits | Misses most of the web | The search engines can block you for a while if you search a lot |

SearXNG only changes how pages are **found**. The app **reads** them the same way in both cases, in a hidden Chrome or Edge. A link that you paste in a message works without SearXNG too.

The model is the same as well. SearXNG gives it better pages to read, not better reasoning.

If `BRAVE_SEARCH_API_KEY` is set in `.env`, the app uses Brave Search and ignores SearXNG.

## Set up SearXNG

You need [Docker](https://docs.docker.com/get-started/get-docker/). Make a folder outside this project, for example `searxng`, with these two files.

`docker-compose.yml`:

```yaml
name: searxng

services:
  searxng:
    container_name: searxng
    image: docker.io/searxng/searxng:latest
    restart: "no"
    ports:
      # 127.0.0.1: other devices on the network can't open it.
      - "127.0.0.1:8888:8080"
    volumes:
      - ./config:/etc/searxng
      - cache:/var/cache/searxng

volumes:
  cache:
```

`config/settings.yml`, with your own long random text as the key:

```yaml
use_default_settings: true

server:
  secret_key: "change this"
  limiter: false

search:
  formats:
    - html
    # The app needs this one.
    - json
```

Then use these commands in that folder:

| To | Run |
| --- | --- |
| Start it | `docker compose up -d` |
| See if it is running | `docker compose ps` |
| Stop it | `docker compose stop` |
| Update it | `docker compose pull`, then `docker compose up -d` |
| Remove it | `docker compose down -v --rmi all`, then delete the folder |

**When the app runs in Docker on Linux, without Docker Desktop,** it can't reach SearXNG on `127.0.0.1`. Add a second line under `ports`, with the address of your computer in Docker. It is usually `172.17.0.1`, and `ip addr show docker0` shows it:

```yaml
      - "172.17.0.1:8888:8080"
```

`SEARXNG_URL` stays `http://localhost:8888`.

Open <http://localhost:8888> and search for something to check that it works. With `restart: "no"` it does not start by itself, so start it again after you restart the computer.

## Switch between the two

1. Open `.env` in this project.
2. To use SearXNG, add this line. To search without it, put `#` in front of the line.

   ```
   SEARXNG_URL=http://localhost:8888
   ```

3. Restart the app. If it runs in Docker, use `docker compose up -d` in the folder of the app: `docker compose restart` does not read `.env` again.

To see which one an answer used, open the web section above the answer. Next to each search it says **SearXNG**, or **Wikipedia and Stack Overflow**.

## Compare them

1. Search without SearXNG first. Open a new chat, turn on the globe, and ask one of the questions below.
2. Open the web section above the answer. Look at the sites that were found, and at the pages that were read.
3. Switch to SearXNG, restart the app, and ask the same question in another **new** chat, with the same model. In the old chat the model would see its first answer.
4. Compare the sites first, then the answers. Is the answer there, is it recent, and does a page that was read support it?

| Ask | What to expect |
| --- | --- |
| Search the web: what is the latest Node.js LTS version? | SearXNG finds nodejs.org. Without it, you get general articles and old questions. |
| در وب جستجو کن: قیمت سنگ مرمر چقدر است؟ | SearXNG finds shops with prices. Without it, you get articles about marble. |
| در وب جستجو کن: آب و هوای تهران امروز چطور است؟ | SearXNG finds weather sites. Without it, you get articles about the climate. |
| Search the web: who wrote The Blind Owl? | Both find it, on Wikipedia. |

The model chooses its own search words, so results differ a little each time.

## When something is wrong

- **"SearXNG could not be reached."** The address is in `.env`, but SearXNG is not running. The app does not go back to Wikipedia by itself: every search fails, and the model answers from what it knows or says that it could not search. Start SearXNG and ask again. The app does not need a restart. If SearXNG is running and the app is in Docker on Linux, see [Set up SearXNG](#set-up-searxng).
- **"SearXNG refused the search (403)."** `json` is missing from `search.formats` in `config/settings.yml`. Add it, then run `docker compose restart`.
- **"Nothing found", for everything.** The search engines may be blocking you for a while. Search on <http://localhost:8888> to see which ones fail, and wait.
- **The web section still says "Wikipedia and Stack Overflow".** The line in `.env` is missing or starts with `#`, or the app was not restarted.
- **There is no web section above the answer.** The model did not search. Check that the globe is on, and start the question with "Search the web".

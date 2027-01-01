# Security policy

## Report a vulnerability

Please do not describe a vulnerability in a public issue.

If the repository's [Security page](https://github.com/niiima/ownai-studio/security) has a **Report a vulnerability** button, use it. Otherwise, open an issue that only asks for a private way to contact the maintainer, without any details.

Include the steps to reproduce the problem and what an attacker could do with it.

Fixes are made on the latest code only. There are no maintained older versions.

## Known limits

The app is meant for local use, or for a network you trust. By default it opens only on the computer it runs on. Users sign in, and see only their own chats. Without HTTPS, passwords and chats are not encrypted on the network. Chats are not encrypted in the database either, so whoever can open it can read them. These alone are not vulnerabilities. Reading the chats of another user through the app is one. Do not expose the app, MongoDB or llama.cpp to the internet.

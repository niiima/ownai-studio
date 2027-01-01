# Security policy

## Report a vulnerability

Please do not describe a vulnerability in a public issue.

If the repository's [Security page](https://github.com/niiima/ownai-studio/security) has a **Report a vulnerability** button, use it. Otherwise, open an issue that only asks for a private way to contact the maintainer, without any details.

Include the steps to reproduce the problem and what an attacker could do with it.

Fixes are made on the latest code only. There are no maintained older versions.

## Known limits

The app is meant for local use, or for a network you trust. By default it opens only on the computer it runs on. Users sign in, and see only their own chats. Without HTTPS, passwords and chats are not encrypted on the network. Chats are not encrypted in the database either, so whoever can open it can read them. These alone are not vulnerabilities. Reading the chats of another user through the app is one.

Commands that the model asks for can change and delete everything in the folder that an admin chose, once an admin approves them, one by one or all of them for an answer or a chat. That is not a vulnerability. These are: a command that runs when no admin approved it or chose not to be asked, one that runs unasked in another chat or while the screen is locked, one that differs from what was shown, one that an admin of another chat or a normal user can approve, and one that reaches the internet or files outside the folder. The same counts for looking at a preview. Showing a picture of the folder needs no approval, but showing a file from outside the folder is a vulnerability. The container is as strong as Docker is.

Installing the packages of a project runs code from that project and its packages, with internet. That code can send away what is in the project. These are vulnerabilities: an install that reaches files outside its project, a preview that changes files, either of them reaching this computer or the local network, an install that runs other steps than an admin was shown, and a ZIP or repository that writes outside its new folder. A preview that reaches the internet from its container is one too, but its page runs in the browser, and can.

Git on this computer runs what a `.git` folder says to, so commands and installs must not change one: each is read-only in the container, and a new or changed setting or hook is undone. Getting one past that is a vulnerability. This also undoes what you change in Git's settings while a command or install runs. Two things are not covered: a project whose hooks or scripts lie among its own files runs what is there now, and so does a folder that a command made to look like a repository without naming it `.git`. Read what a command changed before you run git or its scripts there.

The screen lock keeps people out who use the browser of someone who is away. It does not protect against someone who can open the database or the files of the computer.

Do not expose the app, MongoDB or llama.cpp to the internet.

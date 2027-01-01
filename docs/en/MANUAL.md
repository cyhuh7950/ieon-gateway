<!-- source: docs/MANUAL.md @ db0ca7d -->
# Ieon User Manual

- As of: the 2026-12-29 screens, Ieon App 0.1.12. Menu and button names are **exactly the text on the screen**.
- Basis: an AI worker opened the screens in a test environment and wrote this from what was there. What was checked, and how far, is at the end in [Test evidence](#test-evidence-and-what-is-not-yet-verified).
- To follow the install commands line by line, see the [Beginner's Guide](BEGINNER_GUIDE.md). For advanced behavior and the HTTP API, see the [Reference Manual](MANUAL_REFERENCE.md).

## How to read this manual

| I... | Read it like this |
| --- | --- |
| am new | Find your role in [The workflow at a glance](#the-workflow-at-a-glance) and follow the chapters listed there **in order**. Each chapter gives what you need → steps → check the result → try it → if it doesn't work → next |
| have used it and want only what I need | Look up the job in the [Index](#index), the text on the screen in [Find a button or word](#find-a-button-or-word-az), or the screen name in the [Screen map](#screen-map) and go straight there |
| have something that doesn't work | Find the text you see on the screen in [Part 3 Troubleshooting](#part-3-troubleshooting) |

There are three parts. **Part 1** is the order of work, **Part 2** is each screen, and **Part 3** is troubleshooting.

There are three kinds of Ieon users. Each chapter says who it is for.

| Name | Who | Shown at the top left |
| --- | --- | --- |
| **PC mode** | Someone who uses Ieon only on their own PC. The PC screen (`http://127.0.0.1:28760`) opens without logging in | "This PC" |
| **Hub admin** | Someone who installs and runs a public server (hub). Logs in with a password | "Hub · address · Administrator" |
| **Member** | Someone who signs up on another person's hub. Logs in with an email and password | "Hub · address · email" |

**Words you will see often**

| Word | Meaning |
| --- | --- |
| Engine | The AI program that actually answers: Codex, Claude Code, Antigravity, Grok |
| Conversation (session) | One work conversation you keep using in an engine. It is one row in Ieon's list |
| AI staff | A conversation with a name. You call it in a room with @name |
| Hub | Ieon on a public server, so you can reach it from anywhere |
| Connector | The part on the PC that takes questions and feeds them to the engine. It starts together with Ieon |
| Engine cell | A place inside the hub server that runs an engine. It appears in the list as "Server · name" |
| Personal assistant | An assistant from another company, such as Dots or Duet. It connects through Itmaru |

**How text is shown:** **bold text** is a button or menu you press, and "quoted text" is text on the screen. The arrow in "Settings → Apps and devices" shows the order in which you press things. Put the mouse on the round ⓘ next to a title (tap it on a phone) to see an explanation. Results appear briefly at the top of the screen. Green means it worked. Red means it did not, and the reason is shown with it.

## The workflow at a glance

Work in Ieon goes in this order: **Prepare → Connect → Ask → Expand → Manage**.

| Stage | What you do | Chapter | PC mode | Hub admin | Member |
| --- | --- | --- | --- | --- | --- |
| Prepare | Install | [Chapter 1](#chapter-1-what-you-need-and-installation) | ① | ① | ① on your PC |
| Prepare | First-time setup | [Chapter 2](#chapter-2-start-using-it-on-this-pc-only-first-time-setup) | ② | — | — |
| Prepare | Create the hub, log in | [Chapter 3](#chapter-3-create-a-hub-and-log-in-as-admin) | — | ② | — |
| Prepare | Sign up | [Chapter 15](#chapter-15-use-it-with-several-people) | — | — | ② |
| Connect | Connect a PC to the hub | [Chapter 4](#chapter-4-connect-a-pc-to-the-hub) | — | ③ | ③ |
| Connect | Connect a conversation you use | [Chapter 5](#chapter-5-connect-a-conversation) | to add more | ④ | ④ |
| Connect | Create a new session | [Chapter 6](#chapter-6-create-a-new-session) | when needed | when needed | when needed |
| Ask | Ask and get answers | [Chapter 7](#chapter-7-ask-questions-and-get-answers) | ③ | ⑤ | ⑤ |
| Ask | Have files edited, commands run | [Chapter 8](#chapter-8-work-mode-and-approvals) | when needed | when needed | when needed |
| Ask | See progress and results together | [Chapter 9](#chapter-9-tasks-drawer-see-each-question) | when needed | when needed | when needed |
| Expand | AI staff and rooms | [Chapter 10](#chapter-10-ai-staff-and-rooms) | ○ | ○ | ○ |
| Expand | Work folders, schedules | [Chapter 11](#chapter-11-work-folders-and-schedules) | ○ | ○ | ○ |
| Expand | Messengers | [Chapter 12](#chapter-12-use-it-from-messengers) | ○ | ○ | ○ shared bot |
| Expand | Voice | [Chapter 13](#chapter-13-voice) | ○ | ○ | ○ |
| Expand | Phone and PC app | [Chapter 14](#chapter-14-ieon-app-phone-and-pc) | ○ | ○ | ○ |
| Expand | Personal assistants | [Chapter 18](#chapter-18-personal-assistants) | ○ | ○ | ○ |
| Manage | Open it to several people | [Chapter 15](#chapter-15-use-it-with-several-people) | — | ○ | — |
| Manage | Engine accounts, usage | [Chapter 16](#chapter-16-engine-accounts-and-usage) | ○ | ○ | — |
| Manage | Operations | [Chapter 17](#chapter-17-operations) | partly | ○ | — |

**The shortest path**

- **PC mode:** Chapter 1 → 2 → 7. Install, pick one conversation, and you can ask right away.
- **Hub admin:** Chapter 1 → 3 → 4 → 5 → 7. To let others in, go on to Chapter 15.
- **Member:** Chapter 1 → 15 (15-2) → 4 → 5 → 7.

The numbers (①②③…) are the order you must follow the first time. Pick the rest when you need them.

**Your first day (PC mode)**

| Order | Do this | How to tell it worked | If stuck |
| --- | --- | --- | --- |
| 1 | Install | Opening **Ieon** on the desktop shows the screen | [Chapter 1](#chapter-1-what-you-need-and-installation) |
| 2 | Pick one conversation you use | It is in the left list and ready to send | [Chapter 2](#chapter-2-start-using-it-on-this-pc-only-first-time-setup) |
| 3 | Ask "How far did you get with yesterday's work?" | It answers from where you left off | [Chapter 7](#chapter-7-ask-questions-and-get-answers) |
| 4 | Turn on **Notifications** | You are told when an answer comes while you look at another window | [Chapter 7](#chapter-7-ask-questions-and-get-answers) |
| 5 | To use it while out, connect a Telegram bot | Ask the bot and the same conversation answers | [Chapter 12](#chapter-12-use-it-from-messengers) |

Hana, Duri, and the conversation names in this manual's examples are made up. The pictures are of screens made for testing.

## Index

Find what you want to do and go straight there. To look up text you saw on the screen, see [Find a button or word](#find-a-button-or-word-az).

**Start and connect**

| I want to | Steps | Screen |
| --- | --- | --- |
| Install | [Chapter 1](#chapter-1-what-you-need-and-installation) | — |
| Start on a PC for the first time | [Chapter 2](#chapter-2-start-using-it-on-this-pc-only-first-time-setup) | [First-time setup](#first-time-setup-4-steps) |
| Create the hub admin, log in | [Chapter 3](#chapter-3-create-a-hub-and-log-in-as-admin) | [Create admin](#create-admin), [Log in](#log-in) |
| Sign up on a hub | [15-2](#15-2-members) | [Log in](#log-in), [Waiting for approval](#waiting-for-approval) |
| Connect or disconnect a PC and the hub | [Chapter 4](#chapter-4-connect-a-pc-to-the-hub) | [Hub connection (PC screen)](#hub-connection-pc-screen) |
| Switch between PC mode and hub mode | [Chapter 4](#chapter-4-connect-a-pc-to-the-hub) | [This PC / PC settings](#my-settings--this-pc--pc-settings) |
| Connect a Codex conversation I use | [Chapter 5](#chapter-5-connect-a-conversation) | [Connect conversation window](#connect-conversation-window) |
| Create, sleep, or delete a new session | [Chapter 6](#chapter-6-create-a-new-session) | [New session window](#new-session-window), [Connection settings](#connection-settings) |

**Questions and work**

| I want to | Steps | Screen |
| --- | --- | --- |
| Ask, stop, resend | [Chapter 7](#chapter-7-ask-questions-and-get-answers) | [Messages and input bar](#messages-and-input-bar) |
| Turn AI replies on or off | [Chapter 7](#chapter-7-ask-questions-and-get-answers) | [Conversation header](#conversation-header) |
| Change reply speed or connection mode | [Chapter 7](#chapter-7-ask-questions-and-get-answers) | [Connection settings](#connection-settings) |
| Allow file edits and commands | [Chapter 8](#chapter-8-work-mode-and-approvals) | [To-do cards](#to-do-cards) |
| See progress and results together | [Chapter 9](#chapter-9-tasks-drawer-see-each-question) | [Tasks drawer](#tasks-drawer) |
| Delete stored questions and answers | [Chapter 7](#chapter-7-ask-questions-and-get-answers) | [Connection settings](#connection-settings) |
| AI staff names, roles, rooms | [Chapter 10](#chapter-10-ai-staff-and-rooms) | [Room window](#room-create-and-edit-window), [Room screen](#room-screen) |
| Set work folders, make schedules | [Chapter 11](#chapter-11-work-folders-and-schedules) | [Work tab](#my-settings--work) |

**Messengers, apps, assistants**

| I want to | Steps | Screen |
| --- | --- | --- |
| Connect a messenger bot | [12-1](#12-1-connect-a-bot-pc-mode-hub-admin) | [Messenger connection wizard](#messenger-connection-wizard) |
| Add another bot, switch to another account of mine | [12-2](#12-2-change-who-you-talk-with-and-which-account-you-use) | [Messengers tab](#my-settings--messengers) |
| Let someone else use my bot | [12-3](#12-3-allow-other-peoples-requests) | [Messengers tab](#my-settings--messengers) |
| Use the shared bot as a member | [12-4](#12-4-link-my-account-to-the-shared-bot-members) | [Messengers tab](#my-settings--messengers) |
| Ask by speaking, listen to answers | [Chapter 13](#chapter-13-voice) | [Voice window and live bar](#voice-window-and-live-bar) |
| Install and connect the phone or PC app | [Chapter 14](#chapter-14-ieon-app-phone-and-pc) | [App connect screen](#app-connect-screen) |
| Get notifications | [Chapter 7](#chapter-7-ask-questions-and-get-answers), [Chapter 14](#chapter-14-ieon-app-phone-and-pc) | [Left list](#left-list), [App list screen](#app-list-screen) |
| Connect or disconnect a personal assistant | [Chapter 18](#chapter-18-personal-assistants) | [Assistants tab](#my-settings--assistants) |
| Exchange files with an assistant | [18-4](#18-4-send-files-to-an-assistant), [18-5](#18-5-get-files-an-assistant-made) | [Messages and input bar](#messages-and-input-bar) |

**Management**

| I want to | Steps | Screen |
| --- | --- | --- |
| Open the hub to people, approve, disconnect | [15-1](#15-1-admin) | [Hub security tab](#admin--hub-security) |
| Change my password | [15-2](#15-2-members) | [Account tab](#my-settings--account) |
| Use another engine account, API key, or compatible endpoint | [Chapter 16](#chapter-16-engine-accounts-and-usage) | [Account tab](#my-settings--account) |
| See usage, set limits | [Chapter 16](#chapter-16-engine-accounts-and-usage) | [Account tab](#my-settings--account) |
| Choose where the hub can be reached from | [Chapter 3](#chapter-3-create-a-hub-and-log-in-as-admin) | [Hub security tab](#admin--hub-security) |
| Install on a new server | [Chapter 17](#chapter-17-operations) | [Hub security tab](#admin--hub-security) |
| Turn on new sessions, limits, approval time, staying signed in, server language | [Chapter 17](#chapter-17-operations) | [Register conversations tab](#admin--register-conversations) |
| Call Ieon from my own program | [Chapter 17](#chapter-17-operations) | [External programs tab](#admin--external-programs) |
| Change the screen language | — | [Settings header and tabs](#header-and-tabs), [Log in](#log-in) |
| Fix something that doesn't work | [Part 3](#part-3-troubleshooting) | — |

### Find a button or word (A–Z)

Look up the text you saw on the screen, what it does, and where it is explained.

| Text on the screen | What it does | Explained in |
| --- | --- | --- |
| **Add a messenger** | Use one more bot | [Messengers › Add a messenger](#my-settings--messengers--add-a-messenger) |
| **Add account** | Add an engine account | [Account › Engine account sections](#my-settings--account--engine-account-sections) |
| **Add my address** | Allow the place you are connecting from | [Hub security](#admin--hub-security) |
| **AI replies** switch | Turn AI answers on or off | [Conversation header](#conversation-header) |
| **Allow** (messengers) | Let someone else use your bot | [Messengers](#my-settings--messengers) |
| **Allow**, **Deny** (card) | Permit what the AI wants to do | [To-do cards](#to-do-cards) |
| "Allowed IPs" | Addresses that can open the hub | [Hub security](#admin--hub-security) |
| **Alternate** | Use the same conversation in the Codex app too | [Connection settings](#connection-settings) |
| "Approval card (minutes)" | How long an approval waits | [Register conversations](#admin--register-conversations) |
| **Approve** (members) | Accept a sign-up request | [Hub security](#admin--hub-security) |
| "Archive" | Where unused sessions go | [Left list](#left-list) |
| "Call names" (assistant) | Names that call an assistant in groups | [Assistants › Assistant advanced settings](#my-settings--assistants--assistant-advanced-settings) |
| "Call names" (bot) | Names that call a bot without @ | [Messengers › Bot advanced settings](#my-settings--messengers--bot-advanced-settings) |
| **Change** (messengers) | Change who the bot talks with and your account | [Messengers](#my-settings--messengers) |
| "Compatible endpoint" | Use another company's model | [Account › Engine account sections](#my-settings--account--engine-account-sections) |
| "Concurrent questions" | How many questions one PC takes at once | [Register conversations](#admin--register-conversations) |
| **Connect conversation** | Connect a Codex conversation you use | [Connect conversation window](#connect-conversation-window) |
| **Create install command** | Install on a new server | [Hub security](#admin--hub-security) |
| **Create pairing code** | Connect the Ieon App | [Apps and devices](#my-settings--apps-and-devices) |
| **Create schedule** | Send a question at a set time | [Work](#my-settings--work) |
| "Default account" | Account for conversations not set separately | [Account › Engine account sections](#my-settings--account--engine-account-sections) |
| "Default permission" | Permission first chosen for new sessions | [Register conversations › New session settings](#admin--register-conversations--new-session-settings) |
| **Delete this conversation's server history** | Delete questions and answers kept in Ieon | [Connection settings](#connection-settings) |
| **Disconnect** | Disconnect an assistant | [Assistants](#my-settings--assistants) |
| **Fast replies** | The default: kept ready so answers come fast | [Connection settings](#connection-settings) |
| **Get linking number** | Members link to the shared bot | [Messengers](#my-settings--messengers) |
| **Hand off to another AI staff member** | Show an answer to other staff and give them the next step | [Room screen](#room-screen) |
| "Human tasks" | Choose what the AI must leave to you | [Connection settings](#connection-settings) |
| "Isolation level" | How much is really blocked outside the folder | [Work › Set folders](#my-settings--work--set-folders) |
| **Issue key** | Call Ieon from your program | [External programs](#admin--external-programs) |
| **It ran** | Settle a question with an unknown result | [To-do cards](#to-do-cards) |
| **Itmaru link** | Key and address for assistants | [Assistants](#my-settings--assistants) |
| **Load conversation list** | See the Codex conversations on that PC | [This PC / PC settings](#my-settings--this-pc--pc-settings) |
| **Log in with API key** | Use an account billed by use | [Account › Engine account sections](#my-settings--account--engine-account-sections) |
| **Log out** | Leave on this browser | [Header and tabs](#header-and-tabs) |
| **Mute** | Turn off your sound in a live conversation | [Voice window and live bar](#voice-window-and-live-bar) |
| **New session** | A new conversation with its own folder | [New session window](#new-session-window) |
| **Notifications** | Be told about answers and approvals | [Left list](#left-list) |
| **PC connection link** | Make a link that connects a PC to the hub | [Apps and devices](#my-settings--apps-and-devices) |
| **Personal assistants** | Connect assistants such as Dots | [Assistants](#my-settings--assistants) |
| **Phone notifications** | Get notifications with the app closed | [Apps and devices](#my-settings--apps-and-devices) |
| **Read aloud** | Hear new answers | [Conversation header](#conversation-header) |
| **Resend** | Send a question that did not go out | [To-do cards](#to-do-cards) |
| **Restore** | Use an archived session again | [Left list](#left-list) |
| **Revoke** (device) | Cut off a PC right away | [Apps and devices](#my-settings--apps-and-devices) |
| "Role" | A guide for AI staff | [Messenger advanced](#admin--messenger-advanced) |
| **Room** ＋ | Put several AI staff in one room | [Room create and edit window](#room-create-and-edit-window) |
| **Save visible sessions** | Choose conversations for an external program | [External programs](#admin--external-programs) |
| "Server language" | Language of messenger replies and server text | [Register conversations](#admin--register-conversations) |
| **Set folders** | Folders a staff member uses | [Work › Set folders](#my-settings--work--set-folders) |
| "Shared guide" | Text put before every question in a room | [Room create and edit window](#room-create-and-edit-window) |
| **Shared** | Connection you and Ieon use together | [Connection settings](#connection-settings) |
| "Skill URL" | Address for the Kakao builder | [Messenger advanced](#admin--messenger-advanced) |
| **Sleep** | Rest a new session | [Connection settings](#connection-settings) |
| **Stop waiting** | Stop waiting for an assistant's late answer | [Messages and input bar](#messages-and-input-bar) |
| **Stop** | Stop only this question | [Messages and input bar](#messages-and-input-bar) |
| "Talk with" | Change who the bot talks with | [Messengers](#my-settings--messengers) |
| **Tasks** | All approvals, progress, and results | [Tasks drawer](#tasks-drawer) |
| **Temporary password** | Help a member who forgot the password | [Hub security](#admin--hub-security) |
| **Turn on work mode** | Let it change files and run commands | [Connection settings](#connection-settings) |
| "Usage mode" | Switch between PC mode and hub mode | [This PC / PC settings](#my-settings--this-pc--pc-settings) |
| **Usage · limits** | See use and set limits | [Account › Usage and limits](#my-settings--account--usage-and-limits) |
| "Voice method" | How you speak and listen | [Account › OpenAI voice](#my-settings--account--openai-voice) |
| "What this bot can see" | Choose which conversations a bot shows | [Messengers › Bot advanced settings](#my-settings--messengers--bot-advanced-settings) |

---

## Part 1 Task flow

### Chapter 1 What you need and installation

- **Who:** everyone
- **Purpose:** install Ieon on a PC or server and keep it running
- **When:** once, at the start
- **Screens used:** none (the install window)

Ieon sends questions from the web, messengers, and apps into **Codex and Claude Code work conversations you already use**, and brings back that conversation's answers. It never secretly creates new conversations or copies yours. You can also create a new session if you want ([Chapter 6](#chapter-6-create-a-new-session)).

#### 1-1. What you need

| What you need | Why | If you don't have it |
| --- | --- | --- |
| A Windows 10/11 or Linux PC | Ieon and the connector run on this PC | You can't use Ieon |
| Node.js 20 or later | Runs Ieon | The installer tells you |
| Codex (ChatGPT subscription login) or Claude Code (subscription or API key) | The engine that actually answers | It installs, but you get no answers |
| (Hub) One public server and an https domain | Use it from outside, with several people, or with KakaoTalk and LINE | Use PC mode only. Telegram, Discord, and Slack also work in PC mode |
| (Messengers) A bot token. For KakaoTalk an Open Builder account, for LINE a LINE Developers account | Ask from messengers | Use the web and the app |
| (Voice, optional) An OpenAI API key | Speak in any browser, live voice conversation | Use the voice feature built into the browser |
| (Personal assistants, optional) An assistant account and an Itmaru account (an Itmaru key if there is no button) | Chapter 18 | Use Ieon without assistants |

#### 1-2. Installation (PC mode and hub mode)

**Steps**

1. **The easiest way:** tell the AI you use, "Install Ieon. https://github.com/cyhuh7950/ieon-gateway". It installs everything without asking.
2. To do it yourself, pick your case below.

| Case | What to do |
| --- | --- |
| Windows PC | One line in PowerShell: `irm https://raw.githubusercontent.com/cyhuh7950/ieon-gateway/main/scripts/setup.ps1 \| iex`. Run it again to update |
| Windows PC (you downloaded the files) | Run `pwsh scripts/install.ps1` once in the Ieon folder |
| Linux PC | `bash scripts/ieon.sh init`, then `bash scripts/ieon.sh start --live` |
| Hub (public server) | Run the install command in [Beginner's Guide 8-1](BEGINNER_GUIDE.md) once. If you already have a hub, make a command with **Create install command** in [Chapter 17](#chapter-17-operations) and paste it on the new server |

**Check the result:** on Windows, an **Ieon** shortcut appears on the desktop, and opening it shows the Ieon screen. Ieon also starts by itself when the PC starts. On Linux, open `http://127.0.0.1:28760`.

**If it doesn't work:** if the screen doesn't open, restart the PC and open **Ieon** again. If that fails, see troubleshooting in the [Beginner's Guide](BEGINNER_GUIDE.md).

**Next:** PC mode goes to [Chapter 2](#chapter-2-start-using-it-on-this-pc-only-first-time-setup), a hub to [Chapter 3](#chapter-3-create-a-hub-and-log-in-as-admin).

#### 1-3. What members need

- The **hub address** the hub admin gave you, and your email
- Your PC, with Ieon installed as in 1-2 and Codex logged in

**Next:** [15-2](#15-2-members).

---

### Chapter 2 Start using it on this PC only (first-time setup)

- **Who:** PC mode
- **Purpose:** choose the usage mode and connect the first conversation
- **When:** the first time you open Ieon after installing
- **You need:** the installation (Chapter 1) and a Codex login
- **Screens used:** [First-time setup](#first-time-setup-4-steps), [Left list](#left-list)

**Steps**

1. Open **Ieon** on the desktop. If your latest Codex conversation is already connected, you see "Your most recent conversation … is ready". You are done here; go to [Chapter 7](#chapter-7-ask-questions-and-get-answers).
2. If first-time setup opens, press **This PC only** in "How will you use it?". If you have a hub, press **Connect to my hub** and go to [Chapter 4](#chapter-4-connect-a-pc-to-the-hub).
3. In "Start Ieon", check that the Codex row says "✓ Ready" and press **Continue**.
4. In "Choose a conversation to continue", press one conversation. The list takes about 10 seconds. This is the only choice you must make.
5. In "Ready", press **Open conversation**. Messengers and the hub can wait.

**Check the result:** the conversation is in the left list with the status "Ready to send". First-time setup does not open again next time.

**Try it — Hana's first day**

> 1. Hana used a conversation called "Payment module work" in Codex yesterday. She opens **Ieon** on the desktop.
> 2. She presses **This PC only** → **Continue** → "Payment module work" at the top of the list.
> 3. She presses **Open conversation** and asks "How far did you get with yesterday's work?". If the answer carries on from yesterday, it works.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| The Codex row says "Login required" | Log in to the Codex app. You can also press **Continue** now and log in later |
| The list is empty | Close it with **Do it later** and use "Advanced: enter conversation ID" in [Chapter 5](#chapter-5-connect-a-conversation) |
| You want to see first-time setup again | Open the address with `/#setup` at the end |

**Next:** [Chapter 7 Ask questions](#chapter-7-ask-questions-and-get-answers). To connect more conversations, [Chapter 5](#chapter-5-connect-a-conversation).

---

### Chapter 3 Create a hub and log in as admin

- **Who:** hub admin
- **Purpose:** set the owner of the hub and decide who can reach it
- **When:** right after installing the hub
- **You need:** the hub address (Chapter 1) and an admin password of 10 or more characters
- **Screens used:** [Create admin](#create-admin), [Log in](#log-in), [Hub security tab](#admin--hub-security)

**Steps**

1. Open the hub address in a browser. When "Create admin" appears, enter the password twice and press **Create**.
2. From then on, on the "Log in" screen, **leave the email box empty**, enter only the password, and press **Log in**.
3. In **Settings → Admin → Hub security**, look at "Your current address", then press **Add my address** → **Save**. If phones or other people must get in too, also turn on Cloudflare Access or Tailscale.
4. To run new sessions on the hub itself, press **Log in** under "Codex login (this hub)" in the same tab. Open the address shown, enter the code, and approve.

**Check the result:** the top left shows "Hub · address · Administrator".

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "The two passwords don't match" | Enter the same password in both boxes |
| "Password must be at least 10 characters" | Choose a longer one |
| "Too many failed attempts; temporarily locked. Try again shortly" | Try again after 15 minutes |
| "access denied" | You are not in an allowed place. Open it from an allowed address and fix step 3 |
| "With this setting, the place you're connected from would be blocked…" | Nothing was saved. Press **Add my address** and save again |

**Next:** [Chapter 4 Connect a PC](#chapter-4-connect-a-pc-to-the-hub). To let other people in, [15-1](#15-1-admin).

---

### Chapter 4 Connect a PC to the hub

- **Who:** hub admin, members (their own PC)
- **Purpose:** use the conversations on your PC from the hub screen
- **When:** after you first enter the hub, or when adding a PC
- **You need:** Ieon installed on the PC to connect (Chapter 1) and a hub login (Chapter 3 or 15-2)
- **Screens used:** [Apps and devices tab](#my-settings--apps-and-devices), [Hub connection (PC screen)](#hub-connection-pc-screen)

**Steps — PC connection link (easiest)**

1. On the hub screen, under "Devices" in **Settings → Apps and devices**, open **PC connection link** and press **Create link** → **Copy**. The link works once, for 10 minutes.
2. Open the link **in a browser on the PC you want to connect**. You see "Connect this PC to the hub?".
3. Check that "Hub to connect" is your hub and press **Connect**. If you didn't create the link, press **Cancel**.

**Steps — 6-digit code (when you can't open the link)**

1. On the PC screen, enter the hub address in **Settings → Apps and devices → Hub connection** and press **Connect**. A 6-digit code appears.
2. On the hub screen, in **Settings → Apps and devices → Devices → Connection requests**, check that the code is the same and press **Approve**.

**Check the result:** the PC appears as "Connected" in the "Devices" table on the hub screen. The PC's usage mode changes to "Connect to my hub" by itself.

**Good to know**

- After connecting, use **questions and the conversation list on the hub screen**. The PC screen shows the "This PC is connected to a hub" card and **Open hub screen**.
- That PC's messenger bots turn off. Connect messengers on the hub too ([Chapter 12](#chapter-12-use-it-from-messengers)).
- To change that PC's settings, pick the PC in **Settings → PC settings** on the hub screen.
- To go back to using only the PC, choose "This PC only" in **Settings → This PC → Usage mode** on the PC screen and press **Change usage mode**. Conversation history and bot settings are not deleted.

**Try it — connect a laptop to the hub**

> 1. On her laptop, Hana opens the hub screen and presses **Create link** → **Copy**.
> 2. She pastes it into a new tab on the same laptop and presses **Connect**.
> 3. When "Hana's laptop · Connected" is in the hub's "Devices" table, it is done. For the office PC, she does the same there with a new link.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "The link has expired or was already used…" | Create a new link on the hub |
| "Open the PC connection link on the PC you want to connect…" | Open the link on the PC you are connecting, not on the hub screen |
| "Couldn't reach the hub (check the address and internet)" | Check that the address starts with `https://` and that the internet works |
| "That PC isn't connected…" | Check that the PC is on and Ieon is running |

**Next:** [Chapter 5 Connect a conversation](#chapter-5-connect-a-conversation).

---

### Chapter 5 Connect a conversation

- **Who:** everyone
- **Purpose:** put a Codex conversation you use into Ieon's list
- **When:** after connecting a PC to the hub, or when you want to use another conversation
- **You need:** the PC turned on and logged in to Codex
- **Screens used:** [Connect conversation window](#connect-conversation-window), [PC settings tab](#my-settings--this-pc--pc-settings), [Register conversations tab](#admin--register-conversations)

**Steps**

1. Press **＋ Connect conversation** at the top left.
2. (Hub) Choose your PC in the "PC" box.
3. Press one of your recent Codex conversations. The list takes about 10 seconds.

**Check the result:** "Connected conversation …" appears and the conversation opens. It is also in the left list, on a hub under the PC's name.

**To connect a conversation from another engine (admin, PC mode)**

| Conversation | Steps |
| --- | --- |
| A Codex conversation not in the list | In the connect window, open **Advanced: enter conversation ID**, enter the ID and a name, and press **Connect** |
| A Claude conversation in a server engine cell | Choose the cell in **Settings → PC settings**, then press **Connect** in **Advanced settings → Server Claude conversations** |
| An Antigravity or Grok session | ① Enter the session ID in **Settings → This PC (PC settings on a hub) → Advanced settings → Antigravity · Grok allowlist** and press **Add to allowlist** ② Enter the same ID in **Settings → Admin → Register conversations → Register manually** and press **Save** |
| A running Claude Code window (channel) | See the Claude channel part of the [Reference Manual](MANUAL_REFERENCE.md) |

**Try it:** press **＋ Connect conversation** and choose "Trip planning notes". A dimmed row marked "Connected" is already in your list.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "No PCs are connected…" | Connect a PC first, as in [Chapter 4](#chapter-4-connect-a-pc-to-the-hub) |
| "That PC is off…" | Turn on the PC and Ieon and try again |
| "Couldn't load this PC's Codex list…" | Check that the Codex app is installed and logged in |
| "Ieon can't handle this conversation" | This conversation is set not to be used. Choose another |

**Next:** [Chapter 7 Ask questions](#chapter-7-ask-questions-and-get-answers).

---

### Chapter 6 Create a new session

- **Who:** everyone. It works after the admin (or you, in PC mode) turns the feature on
- **Purpose:** make a new conversation with its own work folder
- **When:** you want to start new work without mixing it into a conversation you use
- **You need:** the feature turned on ("Turn on new session creation" in **Settings → Admin → Register conversations → New session settings**)
- **Screens used:** [New session window](#new-session-window), [Connection settings](#connection-settings), [Left list](#left-list)

**Steps**

1. Press **＋ New session** at the top left.
2. Choose "Engine", and on a hub also "Where". For work with files or commands, choose a PC or engine cell. "Hub (text replies only)" answers in text only.
3. Enter "Name": 2–32 letters, numbers, or -.
4. Choose "Permissions" and press **Create**.
5. Open the session in the list and send the first question. That is when it really starts.

**Check the result:** "Created new session …" appears and the session is in the list.

**After creating it**

| I want to | How |
| --- | --- |
| Let it rest | **Connection settings → New session → Sleep**. It also sleeps by itself after 30 minutes without use. A question wakes it |
| Take it out of the archive | It is archived after 14 days without use. Press **Restore** in the archive at the bottom of the left list |
| Delete it | **Connection settings → New session → Delete**. This can't be undone. The engine's own history stays |

**Try it:** make one with engine Codex, name `trip-plan`, and the default permission, then send "Make a packing table for a four-day trip and save it as a file". The file is made in that session's own folder, so it doesn't mix with other work.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| A message that new sessions are turned off | Turn them on in **Settings → Admin → Register conversations → New session settings**. Members ask the admin |
| "Couldn't create a new session: …" | Fix the reason shown after it (name format, same name, limit) |
| The "The hub needs a Codex login" card | Press **Go to login** and log in to Codex on the hub |

**Next:** [Chapter 7 Ask questions](#chapter-7-ask-questions-and-get-answers).

---

### Chapter 7 Ask questions and get answers

- **Who:** everyone
- **Purpose:** send a question to the conversation you chose and get its answer
- **When:** every day
- **You need:** a connected conversation (Chapter 2, 5, or 6) and AI replies turned on
- **Screens used:** [Conversation header](#conversation-header), [Messages and input bar](#messages-and-input-bar), [To-do cards](#to-do-cards), [Connection settings](#connection-settings)

**Steps**

1. Choose a conversation in the left list. Check that the header says "Ready to send".
2. Write the question in the "Message" box and press **Send**. Enter sends; Shift+Enter starts a new line.
3. The first time on a PC screen, the "AI will answer this question" window may appear. Press **Turn on and send**. It asks only once.
4. The status goes "✓ Received" → "Running…" → "✓ Done" and the answer appears. Press **Stop** to stop it.

**Check the result:** your question is on the right, the answer on the left. The same question and answer are also in the original Codex conversation.

**Handy to know**

- **Answer notifications:** turn on **Notifications** at the bottom left to be told when an answer arrives while you do something else. The answer's content is not included.
- **Turning AI replies off:** on the PC screen, use the "AI replies" switch in the header. On a hub, use **Settings → PC settings → Turn on AI replies**. While off, questions are not sent.
- **Fast replies (default):** Ieon keeps the Codex conversation loaded so answers come quickly. The first question after about an hour of rest takes around 10 seconds more. In this mode, **don't use the same conversation in the Codex app at the same time.**
- **Alternating with the Codex app:** choose **Alternate** in **Connection settings → Advanced**. Close that conversation in the Codex app before you send.
- **Deleting history:** **Connection settings → Delete this conversation's server history**. Only the questions and answers kept in Ieon are deleted. The original Codex or Claude history stays.

**Try it — questions people often ask**

> - Carry on: "How far did you get with yesterday's work? Only what's left, in three lines."
> - Keep it short: "Answer in one line."
> - Stop and ask again: if the answer gets long, **Stop** → "Do it again as a table only."
>
> The question goes into the same conversation, so you don't have to explain the earlier part again.

**If it doesn't work:** a **card** in the conversation shows the reason and buttons. Do what the button says. The full list is in the [Card table](#card-table).

| If you see | Do this |
| --- | --- |
| "Unsent question" | Fix the reason and press **Resend**. It is never resent by itself |
| "Question needing review" | Check in the original app whether it ran, then press **It ran** or **It didn't run** |
| "PC disconnected" | Turn on the PC and Ieon and press **Check again** |

**Next:** to have files edited too, [Chapter 8](#chapter-8-work-mode-and-approvals). To use it from a messenger, [Chapter 12](#chapter-12-use-it-from-messengers).

---

### Chapter 8 Work mode and approvals

- **Who:** everyone (existing Codex and Antigravity conversations)
- **Purpose:** let the AI edit files and run commands, with your permission each time
- **When:** you want real work done, not only an answer
- **You need:** a work folder for the conversation. It is in the table in **Settings → This PC (PC settings on a hub) → Advanced settings**
- **Screens used:** [Connection settings](#connection-settings), [To-do cards](#to-do-cards)

Normal questions only read. Only a conversation with work mode on can edit files or run commands.

**Steps**

1. Open the conversation and press **Connection settings → Turn on work mode**. Confirm in the window, and "Work mode" appears in the header.
2. Send what you want done as a question.
3. When the "OK to edit files?" or "OK to run a command?" card appears, read it and the work folder, then press **Allow** or **Deny**. Allow is for this one time only.
4. If it asks several times, decide each time.

**Check the result:** the same card shows "Run completed", "Run failed", or "Denied — not run", and the answer comes at the end.

**Choosing human tasks (optional):** in **Connection settings → Human task**, pick "Run any command", "Edit any file", or "Request more permissions", or type text such as `git push`, and press **Save**. The AI does not do anything that matches; it hands it to you as a card. Press **Done by me** if you did it, or **Won't do** if you decided not to.

**Try it — hand over a test run**

> 1. In "Payment module work", turn on **Work mode**.
> 2. Send "Run the refund tests and tell me the result".
> 3. The card shows `npm test -- refund` and the work folder. That is what you asked for, so press **Allow**.
> 4. If it shows a command you didn't ask for or a folder you don't know, press **Deny** and ask why.
> 5. When the work is done, turn work mode off. It goes back to reading only.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "This conversation can't use work mode…" | It works only in existing Codex and Antigravity conversations |
| A message that there is no work folder | Add the conversation's work folder in the table named under "You need" |
| "Denied after timeout — not run" | You didn't answer within 15 minutes (default). Ask again |

**Next:** to see several approvals in one place, [Chapter 9](#chapter-9-tasks-drawer-see-each-question).

---

### Chapter 9 Tasks drawer (see each question)

- **Who:** everyone
- **Purpose:** see approvals, progress, and results from all conversations in one place
- **When:** you use several conversations, or an approval is waiting
- **You need:** a question you have sent
- **Screens used:** [Tasks drawer](#tasks-drawer)

**Steps**

1. Press **Tasks** at the bottom left. The number beside it is how many approvals are waiting.
2. Start with "Awaiting approval · human tasks" at the top. You can allow or deny right there.
3. Look at unfinished questions in "In progress · needs review".
4. Press **Details** on a row for more, or **To conversation** to open the conversation.

**Check the result:** approvals you handled leave the list, and finished questions are under "Recent".

**What to look at first**

| What the drawer shows | Meaning | Do this |
| --- | --- | --- |
| An approval request | The AI has stopped and is waiting for you. After 15 minutes (default) it is denied | Look at the command and folder and decide right away |
| "Sending" for a long time | Long work, or waiting for an approval | See whether an approval is waiting on the same row. To give up, **Stop** |
| "Needs review" | It isn't known whether it ran | Press **To conversation** and settle the card |
| Finished under "Recent" | A finished question | Read the answer again with **Details** |

**Try it:** send one question to each of three conversations and open **Tasks**. Allow one approval here and you are done without moving between conversations.

**If it doesn't work:** if a task link shows "Can't view this task", the task belongs to someone else.

**Next:** to name conversations and have them work together, [Chapter 10](#chapter-10-ai-staff-and-rooms).

---

### Chapter 10 AI staff and rooms

- **Who:** everyone (creating roles: admin, PC mode)
- **Purpose:** give conversations names and roles, and ask several of them in one room
- **When:** you want to split work such as research, review, and writing
- **You need:** at least one connected conversation
- **Screens used:** [Connection settings](#connection-settings), [Room window](#room-create-and-edit-window), [Room screen](#room-screen), [Messenger advanced tab](#admin--messenger-advanced)

**Steps**

1. (Optional) Create a role. In **Settings → Admin → Messenger advanced → Create · edit roles**, enter the role ID, name, engines, permissions, and "AI role instructions", then press **Save role**.
2. Name each conversation. In **Connection settings → AI staff name and role**, set the name, icon, and role, then press **Save**.
3. Press **＋ Room** next to "Rooms" on the left, set the name, members (1–10), and lead, then press **Save**. Write the room's purpose in "Shared instructions".
4. Ask in the room. Call someone with `@name` and they answer. If you call no one, the lead answers.
5. To show an answer to another staff member and have them continue, press **Hand off to another AI staff member** on that answer.

**Check the result:** the list shows icons and @names, and each answer in the room shows who gave it.

**Try it — two staff members write a tax article**

> 1. Name the "Tax advice" conversation `TaxBot` and the "Blog writing" conversation `Writer`.
> 2. Make a "Writing room" with both and make `TaxBot` the lead. The shared guide is "We write tax articles for the blog".
> 3. Ask "@TaxBot what do I need for this VAT return?".
> 4. Under the answer, hand it off to `Writer` with "Write this so a beginner can read it".

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "Name: 1–20 characters without spaces…" | Remove the spaces |
| "Another AI staff member already uses this name" | Use another name |
| "Not sent because it's busy with something else" | When that staff member is free, press **Resend to @…** |

**Deleting a room:** in the room, **Room settings → Delete room**. Only the room's history is deleted. Each staff member's conversation stays.

**Next:** to have work done at set times, [Chapter 11](#chapter-11-work-folders-and-schedules).

---

### Chapter 11 Work folders and schedules

- **Who:** everyone
- **Purpose:** choose which folders each staff member uses, and send questions at set times
- **When:** several staff share material, or you ask the same thing every day
- **You need:** the folder already made on that PC. For schedules, the PC and Ieon turned on at that time
- **Screens used:** [Work tab](#my-settings--work)

#### 11-1. Work folders

1. In "Work folder" under **Settings → Work**, on a hub choose "PC · cell" first.
2. In "Folders", enter a name and the full path on that PC (for example `D:/staff/insurance`) and press **Register**.
3. In the "AI staff" table, press **Set folders**. Choose one personal folder and any shared folders (read only / read and write).
4. The confirmation window tells you **how strictly this PC actually blocks access**. Read it and approve.

**Check the result:** the folder's name is in the "Workspace" column.

#### 11-2. Scheduled tasks

1. Choose a conversation in "Scheduled tasks" under **Settings → Work**.
2. Choose daily, interval, or once, and set the time. An interval is 15 minutes or longer.
3. Enter "Daily max" and "Question to send" and press **Create schedule**. Confirm once more in the window.

**Check the result:** the table shows "On · Next …". At that time the question and answer appear in the conversation, and the answer also goes to connected messenger chats. KakaoTalk can't receive messages first.

**Changing it:** press **Edit** in the table, change the values, and press **Save changes**. Use **Turn off** to pause it and **Delete** to remove it.

**Try it — a summary every morning**

> 1. Under scheduled tasks, choose "Payment module work", daily, 09:00.
> 2. Enter "Summarize yesterday's changes in three lines" as the question and 1 as the daily max, then create it.
> 3. When the table shows it is on with the next time, it is done. The answer is in that conversation the next morning.

**If it doesn't work**

| If you see | Meaning and what to do |
| --- | --- |
| "That folder doesn't exist on that PC" | Make the folder first and enter its full path |
| "AI staff are using this folder…" | Detach the folder from that staff member, then remove it |
| "Skipped: in progress", "Skipped: busy" | It was working on another question then. Only that run is skipped |
| "Skipped: PC disconnected", "Skipped: session off" | The PC or the Claude session was off. Keep it on at that time |
| "Skipped: daily limit", "Skipped: account limit" | The schedule's daily max or the account's limit was used up. Raise it or leave it |
| "Skipped: work mode" | A schedule only sends questions. Turn off work mode for that conversation |
| "Skipped: connected to hub" | This PC is connected to a hub. Make the schedule on the hub screen |
| "Paused — the last question's result needs review…" | Settle the card in that conversation and press **Turn back on** |

**Next:** to get answers in a messenger too, [Chapter 12](#chapter-12-use-it-from-messengers).

---

### Chapter 12 Use it from messengers

- **Who:** PC mode and hub admin (bot owner), members (shared bot)
- **Purpose:** ask and get answers in Telegram, Discord, Slack, KakaoTalk, and LINE
- **When:** you want to use it without opening the Ieon screen
- **You need:** a bot and its token. The screen and the [Messenger Setup Manual](MESSENGER_MANUAL.md) show how to make them. KakaoTalk and LINE need a hub (or a public relay)
- **Screens used:** [Messenger connection wizard](#messenger-connection-wizard), [Messengers tab](#my-settings--messengers)

#### 12-1. Connect a bot (PC mode, hub admin)

1. Press **Messengers** at the bottom left and choose the messenger.
2. Make the bot as shown, paste the token, and press **Connect**.
3. When "Send this number to the bot" appears, send that number to the bot in the messenger within 10 minutes. Whoever sends it becomes the bot's owner.
4. Ask the bot something right away.

**Check the result:** the screen changes to "Connected", and the bot answers your question.

Commands in the messenger (in Slack, use `!` instead of `/`):

| Command | What it does |
| --- | --- |
| `/sessions`, `/use number` | Switch to another conversation |
| `/status` | Status of the connected conversation |
| `/allow number`, `/deny number` | Answer an approval card |
| `/stop` | Stop the question sent from this chat |
| `/last` | Get the last answer again |
| `/new engine name` | Create a new session |
| `/help` | See all commands |

#### 12-2. Change who you talk with and which account you use

**Settings → Messengers** has one row per messenger, for example "Codex and Claude on Telegram".

| I want to | Steps |
| --- | --- |
| Change who I talk with | **Change** on that row → choose in "Talk with". The new one answers from your next message |
| Switch to another account of mine | Send the bot one message from the new account, then **Change** → choose its name in "My account" |
| Use one more bot | **Add a messenger** → enter the messenger, token, and who to talk with, then **Add bot**. Then just write to the bot |
| Turn a bot off or delete it | "Turn on this bot" or **Delete bot** in **Change → Advanced settings** |

Changes apply right away. There is no separate save button.

#### 12-3. Allow other people's requests

1. When someone who isn't allowed writes to the bot, they appear in "Access requests" in **Settings → Messengers**. Only the last 24 hours are shown.
2. If you know them, press **Allow**. They can then ask questions in the conversations connected to that bot.

#### 12-4. Link my account to the shared bot (members)

1. In "Messenger connection" under **Settings → Messengers**, press **Get linking number**.
2. Send that number in a 1:1 chat to the bot shown in "Shared bot". It works once, for 10 minutes.
3. When the bot answers "Connected to your Ieon account…", you are done. That messenger shows only your conversations.

To unlink, press **Disconnect** in the same table. **Bot owners should not use this.** They were already registered in 12-1.

**Try it — ask from Telegram while out**

> 1. On the PC, Hana connects the bot and sends it the number. This is needed only once.
> 2. On the subway she sends the bot `/sessions`, then `/use 1` to pick "Payment module work".
> 3. She sends "Which tests are left?" and the same conversation she uses on the PC answers.
> 4. When her coworker Duri writes to the bot, it shows under "Access requests". Duri gets answers only after Hana presses **Allow**.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| A message that the token is not right | Go **Back**, copy the token again, and paste it |
| "Conflict · the same bot is turned on elsewhere" | Don't turn on the same bot on both a PC and a hub |
| "The number expired after 10 minutes…" | Press **Get a new number** |
| No answer in a group | On Telegram, remove the bot and add it again with **Add to a group** in **Settings → Messengers**. Then call the bot with @ or start with its call name. See the [Messenger Setup Manual](MESSENGER_MANUAL.md) |
| Slow answers in KakaoTalk | Wait a moment and send `/last` |

**Next:** to use a personal assistant in a messenger, [Chapter 18](#chapter-18-personal-assistants).

---

### Chapter 13 Voice

- **Who:** everyone (OpenAI voice settings: admin, PC mode)
- **Purpose:** ask by speaking and listen to answers
- **When:** your hands are busy, or you have a lot to say
- **You need:** a microphone. Browser voice needs Chrome, Edge, or Safari; OpenAI voice needs an API key
- **Screens used:** [Messages and input bar](#messages-and-input-bar), [Voice window and live bar](#voice-window-and-live-bar), [Account tab](#my-settings--account)

**Choosing a voice method (Settings → Account → OpenAI voice)**

| Method | How you use it | Cost |
| --- | --- | --- |
| Built-in device (default) | Press 🎤 and speak; the text goes into the input box | None |
| OpenAI speak once, then listen | Press 🎤 and speak, press again and it becomes text. Answers are read in an OpenAI voice | What you use |
| OpenAI live conversation | Press 🎤 once and keep talking. Answers come as sound too | The time you are connected |

**Steps**

1. (Only for OpenAI) Enter the key in **Settings → Account → OpenAI voice**, press **Save key**, then choose "Voice method".
2. Press **🎤** in a conversation. The first time, a notice appears. Read it and press **OK**.
3. Speak. With the first two methods, fix the text in the input box and press **Send**.
4. To hear answers, turn on **🔈 Read aloud** in the header.
5. End a live conversation with **Hang up** in the bar below. It also ends by itself when no one speaks.

**Check the result:** what you said is in the input box, or the bar says "Listening — go ahead".

**Which method to choose**

| When | Method |
| --- | --- |
| You speak now and then and don't want to pay | Built-in device (default) |
| The browser's voice doesn't work or often mishears | OpenAI speak once, then listen |
| You talk at length and can't look at the screen, such as driving or cooking | OpenAI live conversation |

**Good to know**

- If you worry about cost, lower the daily max (30 minutes by default) under [OpenAI voice](#my-settings--account--openai-voice) in **Settings → Account**.
- Press **Mute** on the bar while you talk to someone beside you. Press it again to undo.
- Read aloud skips code. To hear just one answer, press the read button on that answer in the app.
- Live conversation doesn't work in rooms. Choose one conversation.

**Try it:** press 🎤 and say "When is the VAT return due?". If the text in the box is right, press **Send**. If a word is wrong, fix it first.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "This browser doesn't support voice input…" | Open it in Chrome, Edge, or Safari, or add an OpenAI key |
| "Can't use the microphone…" | Allow the microphone in the browser settings |
| "Didn't hear anything…" | Press again and speak |

You can't give approvals by voice. Use the card's buttons.

---

### Chapter 14 Ieon App (phone and PC)

- **Who:** everyone
- **Purpose:** use conversations, approvals, rooms, and voice in a phone or PC app
- **When:** you are out, or want phone notifications
- **You need:** an Android phone or a Windows PC, and an Ieon address the app can reach (usually the hub address). There is no iPhone app yet; on an iPhone, open the hub screen in a browser
- **Screens used:** [Apps and devices tab](#my-settings--apps-and-devices), [Ieon App screens](#ieon-app-screens)

**Steps**

1. Get the app. Open `hub address/app` in the phone's browser to download the Android app. The PC app is in **Settings → Apps and devices → Get the app**.
2. Open the downloaded file to install it. If the phone asks about the source, allow it. Each window is explained in the [Ieon App Guide](APP_GUIDE.md).
3. On the web screen, press **Create pairing code** in **Settings → Apps and devices → Connect Ieon App**. The server address and an 8-digit code appear.
4. In the app's "Connect Ieon", enter the server address and pairing code and press **Connect**. The code works once, for 10 minutes.

**Check the result:** the app shows your rooms and AI staff, and this device is in the "Connect Ieon App" table on the web.

**What you can do in the app**

| Job | Screen |
| --- | --- |
| Ask, read answers, stop, approve | [App conversation screen](#app-conversation-screen) |
| Make and use rooms | [App room screen](#app-room-screen) |
| See approvals and progress together | [App tasks screen](#app-tasks-screen) |
| Send files to an assistant and get files | [App conversation screen](#app-conversation-screen) |
| Notifications, language, disconnect | [App list screen](#app-list-screen) |

**Settings** such as connecting conversations, accounts, and messengers **are changed only on the web screen.**

**Try it:** open `hub address/app` on the phone and install it, then make a connection code on the PC screen. Enter the address and the 8 digits on the phone and a list such as "Codex · Hana's laptop" appears. Turn notifications on to hear about approval requests right away.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "The pairing code is 8 digits." | Check the digits again |
| It doesn't connect | The code is over 10 minutes old or already used. Make a new one. Also check the server address and the phone's internet |
| "New version … available — download" | Press it and install over the old app. You don't need to connect again |
| No notifications when the app is closed | The admin must upload two files in "Phone notifications" in the [Apps and devices tab](#my-settings--apps-and-devices) |

---

### Chapter 15 Use it with several people

- **Who:** hub admin (15-1), members (15-2)
- **Purpose:** several people use one hub, each with their own PC and conversations
- **When:** you open the hub to family or colleagues
- **You need:** admin: a hub (Chapter 3). Members: the hub address and a PC with Ieon installed (1-3)
- **Screens used:** [Hub security tab](#admin--hub-security), [Log in](#log-in), [Waiting for approval](#waiting-for-approval), [Account tab](#my-settings--account)

#### 15-1. Admin

**Steps**

1. In "Multiple users" under **Settings → Admin → Hub security**, turn on "Multi-user (accept sign-up requests)".
2. In "Security (hub access restriction)" at the top of the same tab, open the hub so those people can reach it.
3. Give them the hub address.
4. When a request arrives, press **Approve** in the "Multiple users" table. If you don't know the person, press **Reject**.
5. (Optional) Set "Member daily question limit". For a different limit per person, use the "Limit" column.

**Check the result:** the status in the table changes to "Active".

**Managing active members**

| Button | What it does |
| --- | --- |
| **Disconnect** | Logs them out at once and blocks them |
| **Turn back on** | Lets a disconnected person in again |
| **Temporary password** | Makes a new password for someone who forgot theirs. Shown only once |
| **Delete** | Deletes all of that person's Ieon history, rooms, schedules, and PC connections. This can't be undone |

Even the admin can't see what members say in conversations. Backups and limits are in the [Hub Operations Manual](OPERATIONS.md).

#### 15-2. Members

**Steps**

1. Open the hub address and enter your email and a password (10 or more characters).
2. Read the **Terms of Use** and **Privacy Policy**, tick the agreement box, and press **Sign-up request**. "Waiting for approval" appears.
3. When the admin approves, **Log in** with the same email and password.
4. Connect your PC ([Chapter 4](#chapter-4-connect-a-pc-to-the-hub)).
5. Connect a conversation ([Chapter 5](#chapter-5-connect-a-conversation)) and ask ([Chapter 7](#chapter-7-ask-questions-and-get-answers)). For messengers, see [12-4](#12-4-link-my-account-to-the-shared-bot-members).

**Check the result:** the top left shows "Hub · address · my email".

**Changing your password:** in "My password" under **Settings → Account**, enter the current and new passwords and press **Change**. Logins elsewhere end. If you forgot it, ask the admin for a temporary password.

**Try it — invite Duri**

> 1. Hana turns on multi-user and tells Duri the hub address.
> 2. Duri requests an account by email and sees "Waiting for approval".
> 3. Hana checks Duri's email in the table and presses **Approve**.
> 4. Duri logs in and connects their own laptop. Duri sees only Duri's conversations.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "Sign-up requests are not being accepted right now" | The admin must turn on multi-user |
| "This email has already applied — try logging in" | Press **Log in** |
| "This account can't be used (contact the admin)" | The admin rejected or disconnected it |

There is a separate guide for members: the [Member Guide](MEMBER_GUIDE.md).

---

### Chapter 16 Engine accounts and usage

- **Who:** PC mode, hub admin
- **Purpose:** decide whose usage a question counts against, and set limits
- **When:** you have more than one account, hit a limit, or want to cap API costs
- **You need:** the account (subscription), API key, or compatible endpoint you want to use
- **Screens used:** [Account tab](#my-settings--account)

**If you change nothing,** Ieon uses the Codex and Claude accounts already logged in on that PC. There is nothing to do.

**Steps — use another account**

1. In **Settings → Account**, on a hub choose "Account location" first.
2. Open the engine's section (for example **Codex accounts**), enter a label, and press **Add account**.
3. Log in on the new row in one of these ways.

| Way | How |
| --- | --- |
| Subscription | **Log in** → **Open approval window** → approve there. If a code appears, paste it in the box |
| API key | Enter the key and press **Log in with API key** (**Enter API key** for Claude, Antigravity, and Grok) |
| Compatible endpoint | Enter the address, model name, and key, and press **Save compatible endpoint**. Used only for new sessions made in Ieon |

4. Choose it in "Default account", or choose an account per conversation in the table below.

**Check the result:** the account row says "Logged in", and the conversation header's "Account · …" shows it.

**Steps — usage and limits**

1. Open **Settings → Account → Usage · limits** to see "Questions today" and "Tokens this month" per account.
2. For API key accounts you can set "Daily question limit" and "Monthly token limit". Empty means no limit.

**Try it — work on the work account**

> 1. Open the Codex account section, use the label "Work", **Add account** → **Log in**.
> 2. Leave the default account and change only "Payment module work" to "Work" in the conversation table.
> 3. When that conversation's header shows the "Work" account, it is done. Other conversations go out from your own account as before.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| An account is greyed out | Read the reason beside it (not logged in, new sessions only, and so on) |
| "Not saved: that address can't be reached…" | Check the address and `/v1`. For Claude, leave `/v1` out |
| "This conversation's API account hit its limit" | Raise the limit in **View or change limits** on the card, or choose another account |

Ieon never switches to another account or a paid API by itself. Antigravity compatible endpoints can't be used yet.

---

### Chapter 17 Operations

- **Who:** hub admin (partly PC mode too)
- **Purpose:** settings and checks that keep the hub steady
- **When:** once when you open it, then as needed
- **You need:** the admin login
- **Screens used:** [Register conversations tab](#admin--register-conversations), [Hub security tab](#admin--hub-security), [External programs tab](#admin--external-programs)

**Steps by job**

| I want to | Steps |
| --- | --- |
| Turn on new sessions, set how many | **Settings → Admin → Register conversations → New session settings** → "Turn on new session creation" |
| Allow commands and internet in new sessions | "Allow choosing full (commands, internet) when creating" in the same place |
| Set how many questions one PC takes at once | **Settings → Admin → Register conversations → Concurrent questions · wait time** |
| Set how long approval cards wait (15 minutes by default) | "Approval card (minutes)" in the same place |
| Set how long logins last | "Stay signed in (days)" in the same place |
| Set the language of messenger replies and server text | "Server language" in **Settings → Admin → Register conversations** |
| Choose where the hub can be reached from | "Security (hub access restriction)" in **Settings → Admin → Hub security** |
| Remove a PC connection | **Revoke** in the table in **Settings → Apps and devices → Devices** |
| Back up, restore, update | [Hub Operations Manual](OPERATIONS.md) |

**Installing on a new server**

1. In **Settings → Admin → Hub security → Install on a new server**, press **Create install command** → **Copy**.
2. Paste it into the new server's terminal and run it. The command works for 1 hour only.
3. When it finishes, continue from [Chapter 3](#chapter-3-create-a-hub-and-log-in-as-admin).

**Calling Ieon from your own program**

1. In **Settings → Admin → External programs**, enter a program name and press **Issue key**.
2. **Copy** the key into the program's settings. It is shown only this once.
3. Choose the conversations the program may see and press **Save visible sessions**.
4. See the [API Guide](API_GUIDE.md) for how to call it. When you no longer need it, press **Revoke**.

**Check the result:** changes are saved right away and a green message appears at the top. The approval card time applies to new cards, and the login period from the next login.

**Check these now and then**

| When | Where | How it should look |
| --- | --- | --- |
| Answers don't come | **Settings → Apps and devices → Devices** | Every PC you use is "Connected" |
| Daily | Numbers and the access request band in the left list | No approval waiting and no request from a stranger |
| Weekly | Usage and limits in **Settings → Account** | API key accounts used about what you expected |
| Monthly | The member table and the "Devices" table | No person or PC that is no longer used. If there is, cut it off |
| Before updating | Backup in the [Hub Operations Guide](OPERATIONS.md) | There is a backup you just made |

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| A message that this setting would block where you are now | It was not saved. Press **Add my address** and save again |
| The install command doesn't work | An hour has passed. Create the install command again |
| An external program can't find a conversation | Check that you chose its conversations and saved them |
| You lost an external program's key | It can't be shown again. Revoke it and issue a new one |

**Next:** for each screen in detail, [Part 2](#part-2-screen-by-screen). For backup and updates, the [Hub Operations Guide](OPERATIONS.md).

---

### Chapter 18 Personal assistants

- **Who:** everyone
- **Purpose:** use the assistants you already have (Dots, Duet, Pickle, Muse, Bird) in the Ieon web, app, and messengers
- **When:** you want them in one place without opening each assistant's app
- **You need:** the assistant's account and an Itmaru account. If you see the **Connect Itmaru** button, that is all. Without the button, the assistant must be registered in Itmaru and you need an Itmaru key (the Itmaru admin makes it on the admin screen)
- **Screens used:** [Assistants tab](#my-settings--assistants), [Messengers tab](#my-settings--messengers), [Messages and input bar](#messages-and-input-bar)

> The assistant checked for real is Dots (Telegram 1:1 chat, group chats, and sending and getting files, plus Ieon App on a phone). Others connect with the same steps once they are registered in Itmaru.

#### 18-1. Connect assistants

**If you see the "Connect Itmaru" button (the easiest way):**

1. Press **Personal assistants** at the bottom left, then **Connect Itmaru**.
2. On the Itmaru screen, allow Ieon. If it asks you to sign in, sign in first.
3. You come back to Ieon by itself and all your assistants in Itmaru are connected. There is no key or code to copy.

- **Adding a new assistant:** press **Connect in Itmaru** in the assistant's row and connect it there. It appears by itself when you open the assistants screen in Ieon.
- **When the key expires:** Ieon renews it by itself from 30 days before. You do nothing.
- **Groups:** the first time an assistant joins a group, "This assistant may remember what was said in other rooms." appears once. Read it and press **Got it**.
- Assistants connected this way can be used only by their owner, and group conversations are always separate from 1:1.

The button appears on a hub with an internet address (https) when Itmaru supports this. It does not appear in an Ieon installed only on a PC or for an account already connected with a key. Use the steps below there.

**If there is no button (connect with an Itmaru key):**

1. Press **Personal assistants** at the bottom left.
2. If the "Itmaru key" box appears, paste the key and press **Connect**. You do this only once.
3. The assistants found appear already ticked. If they are right, press the one button that connects them all. Untick only those you don't want.
4. If an assistant shows "Consent needed", press **Give consent**.

**If the assistant's app isn't linked yet (connect without a code):** that assistant's row has its own **Connect** button. It appears only for assistants your administrator has prepared.

1. Press **Connect**. A new window opens.
2. Check that the name shown (for example "Ieon … · my email") is yours, and press **Start**.
3. Follow the window's steps and allow access in the assistant's app. There is no code to copy.

Ieon notices when you finish and connects by itself, even if you close the Ieon screen. The window's address works for 10 minutes; after that, press **Open the window again**. Don't send this address to anyone else.

If an assistant in use is cut off on the app's side, "App disconnected" appears. Press **Reconnect** and follow the same steps; the conversation and chat settings stay.

**Check the result:** once Ieon confirms the assistant is available to you in Itmaru, the status changes to "Connected". Connecting with **Connect Itmaru** sends no test message to the assistant, so your first question shows whether answers arrive. Press **Open chat** to talk right away. It is also in the left list.

#### 18-2. Use it in a 1:1 messenger chat

1. Press **Connect a messenger** in the assistant's row, or open **Settings → Messengers**.
2. On that messenger's row, press **Change** and choose the assistant in "Talk with". To give the assistant its own bot, enter the token and the assistant in **Add a messenger**.
3. Talk to the bot as usual. It is the same conversation as on the web.

Set "Talk with" to "Codex and Claude" to go back to the conversation you used before.

#### 18-3. Use it in a group (Telegram, Discord, Slack)

1. Add the assistant's bot to the group. On Telegram, go to **Settings → Messengers**, press **Change** on its row, then **Add to a group**, and pick the group. If you added the bot in Telegram yourself and it does not answer, remove it and add it again with this button.
2. Call the bot: `@botname make a shopping list`. The group is added by itself the first time you call it. It does not answer messages that don't call it. The **default bot** is not added by itself: write one message, then tick that group in "Messenger chats" under **Settings → Assistants**.
3. The name alone works too. On Telegram, the bot must have been added with **Add to a group**: `Dots, make a shopping list`
4. To have two work together, put the names side by side: `Dots Duet, plan a trip`. The result ends with who worked on it.

Everyone in the group can see the answers.

#### 18-4. Send files to an assistant

| Where | How |
| --- | --- |
| Ieon web | Press **📎** next to the input box, drop files, or paste a picture, then **Send** |
| Ieon App (0.1.12 or later) | Choose files with **📎** next to the input box, then **Send** |
| Telegram, Discord, Slack, LINE | Send a document, photo, voice message, or video in the chat you use with the assistant. In a group, write the assistant's name in the caption |

Up to 10 files and 20 MB in total at a time. Text is optional. Press a file's name to remove it. You can't send files from KakaoTalk.

**You can send a file first and then type your question.** In a messenger, messages and files you send while the assistant is answering wait their turn and go in order ([18-6](#18-6-approvals-waiting-disconnecting)). If the assistant doesn't take that type of file, one line tells you.

#### 18-5. Get files an assistant made

| Where | How they arrive |
| --- | --- |
| Telegram, Discord, Slack 1:1 | As attachments after the answer. Up to 50 MB each, usually 20 MB on Discord |
| Groups | Neither the files nor their names are posted. You only get one line: "View your private files on Ieon web". File names and links inside an answer are replaced with "(private file)". Only you can see the full answer and the files, in the Ieon web or app |
| Ieon web and app (0.1.11 or later) | Press the file name under the answer to save it. In the Android app, press it again after saving to open it |
| LINE, KakaoTalk | Bots can't send documents. Get them in the Ieon web or app |

You can get files only while Itmaru keeps them (usually 7 days). For a Slack app made earlier, add the `files:read` and `files:write` permissions and install it again ([Messenger Setup Manual 6.7](MESSENGER_MANUAL.md)).

#### 18-6. Approvals, waiting, disconnecting

- **Approvals:** answer with the card on the web or `/allow number` in the messenger. If it says "Please approve in the assistant's app", approve there. It then continues and tells you the result.
- **Writing more while you wait (messengers):** you can keep sending while the assistant is answering. Each message goes once, in order, after the previous answer. Up to 10 can wait. If the result of the previous message is unknown, the waiting ones are not sent and you are told. `/stop` stops the current work and every message waiting in that chat. In the Ieon web and app, you can send after the answer arrives.
- **Forwarded text and other assistants' answers:** when you forward someone's message in Telegram, call other assistants together, or hand over another AI's answer in a room, that text goes as reference material, apart from your instruction. There is nothing to set. Text you paste yourself goes as your own writing. Assistants that don't accept this get one message as before.
- **When it takes long:** leave it and the answer comes when it is done. To ask for something else first, use **Stop waiting** (`/giveup` in a messenger). The assistant may keep working, and you are not told about a late answer.
- **Disconnecting:** press **Disconnect** in the assistant's row. It leaves every chat and its conversation history in Ieon is deleted. The conversation in the assistant's app stays. An Itmaru key you entered yourself stays in Itmaru, so delete it there if you no longer need it. If you connected with the **Connect Itmaru** button, **Unlink from Itmaru** also ends the connection in Itmaru.

**Try it — hand a file to Dots**

> 1. In **Settings → Assistants**, check that Dots is "Connected" and open the chat.
> 2. Choose a table file with **📎** and send "Summarize it in three lines and turn the table into a PDF".
> 3. Press the PDF's name under the answer to get it. If you asked in Telegram, it comes as an attachment after the answer.

**If it doesn't work**

| If you see | Do this |
| --- | --- |
| "The assistant's side isn't ready yet…" | Tell your administrator. The assistant's connector isn't switched on yet |
| "Couldn't open the assistant's connection window…" | Press **Connect** again shortly |
| "The Itmaru connection was lost…" | Press **Connect Itmaru** and allow it again. Your assistants and room settings stay |
| "This connection was not started here or is too old…" | Press **Connect Itmaru** again in the browser where you started. Allow it within 30 minutes |
| "Not registered in Itmaru" | The Itmaru admin must register the assistant and allow it for your key |
| "Couldn't connect" | Press **Try again** |
| The "The assistant isn't connected" card | Check the status in **Open assistant settings** and press **Check again** |
| No answer in a group | On Telegram, check that the bot was added with **Add to a group**. Check that the group is ticked and that you called it by name |
| "No assistant is connected to this chat" | The assistant was disconnected or this chat was removed. Connect it or check the chat under **Settings → Assistants** on the web, then send again |

---

## Part 2 Screen by screen

Every screen is described in the same order: **how to open · what it does · steps · picture · main items**. The red numbers in a picture match the numbers on the line below it.

### Screen map

| Where | Screen | How to open |
| --- | --- | --- |
| Getting in | [Log in](#log-in) · [Create admin](#create-admin) · [Waiting for approval](#waiting-for-approval) · [Terms and privacy](#terms-of-use-and-privacy-policy) · [First-time setup](#first-time-setup-4-steps) | Open the Ieon address and the one you need appears |
| Conversation screen | [Left list](#left-list) · [Conversation header](#conversation-header) · [To-do cards](#to-do-cards) · [Messages and input bar](#messages-and-input-bar) | The first screen |
| Windows on it | [Connect conversation](#connect-conversation-window) · [New session](#new-session-window) · [Room](#room-create-and-edit-window) · [Messenger connection](#messenger-connection-wizard) | Buttons in the left list |
| Side panels on it | [Tasks drawer](#tasks-drawer) · [Connection settings](#connection-settings) | **Tasks** at the bottom left · **Connection settings** at the top right |
| Settings → My settings | [This PC / PC settings](#my-settings--this-pc--pc-settings) · [Work](#my-settings--work) ([folders](#my-settings--work--set-folders)) · [Account](#my-settings--account) ([engine accounts](#my-settings--account--engine-account-sections), [usage](#my-settings--account--usage-and-limits), [voice](#my-settings--account--openai-voice)) · [Messengers](#my-settings--messengers) ([add](#my-settings--messengers--add-a-messenger), [advanced](#my-settings--messengers--bot-advanced-settings)) · [Assistants](#my-settings--assistants) ([advanced](#my-settings--assistants--assistant-advanced-settings)) · [Apps and devices](#my-settings--apps-and-devices) | **Settings** at the bottom left |
| Settings → Admin | [Register conversations](#admin--register-conversations) ([new session settings](#admin--register-conversations--new-session-settings)) · [Messenger advanced](#admin--messenger-advanced) · [Hub security](#admin--hub-security) · [External programs](#admin--external-programs) | **Settings → Admin** |
| Ieon App | [Connect](#app-connect-screen) · [List](#app-list-screen) · [Conversation](#app-conversation-screen) · [Room](#app-room-screen) · [Tasks](#app-tasks-screen) | The Ieon App on a phone or PC |

### Conversation screen (`/`)

#### Log in

- **How to open:** open the hub address. The PC screen logs in by itself, so you don't see this there.
- **What it does:** enter the hub, request sign-up, choose the screen language.
- **Steps:**
  1. The admin leaves the email empty and enters only the password. Members enter email and password.
  2. Press **Log in**.
  3. If you are new, tick the agreement box and press **Sign-up request**.

![Log in](../images/manual/en/login.webp)

① Email · ② Password · ③ Log in · ④ Agreement · ⑤ Sign-up request · ⑥ Language

| Item | Description |
| --- | --- |
| "Email (admin: leave blank)" | The member's email. Shown only on hubs with multi-user on |
| "Password" | 10 or more characters |
| **Log in** | Enter. After 5 wrong tries it is locked for 15 minutes |
| "Terms of Use" and "Privacy Policy" agreement box | Needed only for a sign-up request. Press the text to open it in a new tab |
| **Sign-up request** | Sends the request and goes to [Waiting for approval](#waiting-for-approval) |
| Language | Screen language, Korean or English. Applies to this browser only |

#### Create admin

- **How to open:** it appears by itself when you open a hub that has no admin yet.
- **What it does:** set the hub admin's password.
- **Steps:**
  1. Enter the same password in both boxes.
  2. Press **Create**. The conversation screen opens right away.

![Create admin](../images/manual/en/admin.webp)

① Password · ② Confirm password · ③ Create

| Item | Description |
| --- | --- |
| "Password", "Confirm password" | 10 or more characters; both boxes must match |
| **Create** | Creates the admin and logs in. If one exists: "An admin already exists. Please log in" |

#### Waiting for approval

- **How to open:** it appears after a sign-up request, or when you log in before approval.
- **What it does:** tells you that the admin's approval is still pending.
- **Steps:**
  1. Tell the admin that you applied.
  2. When you hear it is approved, reload the screen or log in again.

![Waiting for approval](../images/manual/en/pending.webp)

① Waiting for approval · ② Log out

| Item | Description |
| --- | --- |
| "Waiting for approval" | Not approved yet. The ⓘ explains more |
| **Log out** | Back to the login screen. Your request stays |

#### Terms of Use and Privacy Policy

- **How to open:** press the text in the agreement box on the login screen, or open `hub address/terms` and `hub address/privacy`. In the app, press **Privacy Policy**.
- **What it does:** tells you the conditions for using the hub, and what information is kept where and for how long.
- **Steps:**
  1. Read both before you request sign-up.
  2. Go back to the login screen and tick the agreement box.

| Item | Description |
| --- | --- |
| "Terms of Use" | What to follow when using the hub |
| "Privacy Policy" | What information is stored and how to delete it |

#### First-time setup (4 steps)

- **How to open:** it appears by itself when the PC screen has no connected conversation. To see it again, add `/#setup` to the address.
- **What it does:** choose the usage mode and connect the first conversation.
- **Steps:** go through the steps below from the top. Steps already decided are skipped.

![First-time setup (4 steps) 1](../images/manual/en/setup-mode.webp)

① This PC only · ② Connect to my hub · ③ Do it later

![First-time setup (4 steps) 2](../images/manual/en/setup-pick.webp)

① Conversation to continue · ② Do it later

| Step | Text on the screen | What to do |
| --- | --- | --- |
| 1 | "How will you use it?" | **This PC only** or **Connect to my hub**. "Ieon public service" is coming soon |
| 2 | "Start Ieon" | Check that Codex says "✓ Ready", then **Continue** |
| 3 | "Choose a conversation to continue" | Press one recent Codex conversation |
| 4 | "Ready" | **Open conversation**. Messengers and the hub can be done now with **Set up**, or later |

| Item | Description |
| --- | --- |
| **Do it later** | Sets "This PC only" and closes |
| The Claude Code row, "Later" | Connect Claude conversations later, as in [Chapter 5](#chapter-5-connect-a-conversation) |

#### Left list

- **How to open:** always shown after logging in. On a phone it is the first screen.
- **What it does:** choose conversations and rooms, connect new ones, go to other screens.
- **Steps:**
  1. Press a conversation or room to open it.
  2. A number badge means something needs your attention. Open those first.
  3. Use the top buttons for new conversations and the bottom buttons for other screens.

![Left list](../images/manual/en/list.webp)

① Connect conversation · ② New session · ③ Messenger access requests · ④ New room · ⑤ Conversation (AI staff) · ⑥ Notifications · ⑦ Tasks · ⑧ Messenger · ⑨ Personal assistant · ⑩ Settings

| Item | Description |
| --- | --- |
| Text under "Ieon" | Where you are: "This PC" or "Hub · address · Administrator" (or your email) |
| **＋ Connect conversation** | Opens the [connect conversation window](#connect-conversation-window) |
| **＋ New session** | Opens the [new session window](#new-session-window). If the feature is off, you are told when you create one |
| "Choose a usage mode — …" | Shown only on a PC with no usage mode set. Press it to go to Settings |
| "Messenger access requests" strip | Shown when someone who isn't allowed wrote to the bot |
| "Rooms", **＋ Room** | Room list and [creating a room](#room-create-and-edit-window) |
| "AI staff (conversations)" | Conversation rows with icon, name, and "@name · engine · status". On a hub they are grouped by PC |
| The archive | New sessions archived after long disuse. Use them again with **Restore** |
| **Notifications** | Tells you about answers and approval requests while you are not looking at the tab. Content is not included |
| **Tasks** | [Tasks drawer](#tasks-drawer). The number beside it is the approvals waiting |
| **Messengers** | [Messenger connection wizard](#messenger-connection-wizard). For members, it goes to "Messenger connection" in Settings |
| **Personal assistants** | [Assistants tab](#my-settings--assistants) |
| **Settings** | [Settings screen](#settings-screen-settings) |
| **Log out** | Leave on this browser |

#### Conversation header

- **How to open:** choose a conversation and it is at the top right.
- **What it does:** shows the conversation's engine, account, and status, and turns AI replies on or off.
- **Steps:**
  1. Before sending, check that the status is "Ready to send".
  2. To hear answers, turn on **🔈 Read aloud**.
  3. Change settings for this conversation only in **Connection settings**.

![Conversation header](../images/manual/en/chat.webp)

① Engine · ② Account · ③ Status · ④ AI replies switch · ⑤ Read aloud · ⑥ Connection settings · ⑦ My question · ⑧ Answer · ⑨ Voice input · ⑩ Message box · ⑪ Send

| Item | Description |
| --- | --- |
| **←** | Back to the list on a phone |
| Engine name | Codex, Claude, Personal assistant, and so on |
| "Account · …" | The account this conversation's usage counts against |
| "Work mode" | Shown only while work mode is on ([Chapter 8](#chapter-8-work-mode-and-approvals)) |
| Status | [Status text table](#status-text-table) |
| "AI replies" switch | Turns AI replies on or off on the PC screen. On a hub it shows "AI replies (PC settings)" and tells you where to change it |
| **🔈 Read aloud** | Reads new answers aloud. Code is skipped |
| **Connection settings** | [Connection settings](#connection-settings). On a phone, **⋯** |

#### To-do cards

- **How to open:** they appear by themselves under the conversation header when something needs you.
- **What it does:** tells you on the spot why a question is stuck and what to do.
- **Steps:**
  1. Read the card's title and text. For an approval card, check the command and work folder.
  2. Press the card's button. The card disappears or shows the result.

![To-do cards](../images/manual/en/card.webp)

① Work mode mark · ② Command to run · ③ Allow (this once) · ④ Deny

| Item | Description |
| --- | --- |
| Title | What is needed. All kinds are in the [Card table](#card-table) |
| Text | The command to run, the files to edit, the work folder, the time left |
| **Allow**, **Deny** | Approval cards. Allow is for this one time only |
| **Done by me**, **Won't do** | Record the result of a task handed to you |
| **It ran**, **It didn't run** | Settle a question whose result is unknown. Check in the original app first |
| **Check again**, **Resend** | Try again after fixing the reason |

#### Messages and input bar

- **How to open:** choose a conversation and they are in the middle and at the bottom.
- **What it does:** send questions, read answers, speak, exchange files with an assistant.
- **Steps:**
  1. Write the question in the "Message" box. In an assistant conversation you can add files with **📎**.
  2. Press **Send**.
  3. The answer appears after "✓ Received" → "Running…" → "✓ Done". Press **Stop** to stop it.
  4. If a file name is under the answer, press it to get the file.

![Messages and input bar](../images/manual/en/chat.webp)

① Engine · ② Account · ③ Status · ④ AI replies switch · ⑤ Read aloud · ⑥ Connection settings · ⑦ My question · ⑧ Answer · ⑨ Voice input · ⑩ Message box · ⑪ Send

| Item | Description |
| --- | --- |
| Speech bubbles | Your questions on the right, answers on the left |
| Status under the question | "✓ Received", "Running…", "✓ Done", "Not sent", "Awaiting permission check", "Stopped" |
| **🎤** | Speak instead of typing ([Chapter 13](#chapter-13-voice)). Fix the text before sending |
| **📎** | Choose files for an assistant. Shown only in assistant conversations. Up to 10 files, 20 MB in total |
| Name of a chosen file | Press it to remove the file |
| "Message" box | Enter sends; Shift+Enter starts a new line |
| **Send** | Send the question |
| **Stop** | Stop only this question. The conversation stays as it is |
| **Stop waiting** | Stop waiting for an assistant that takes long |
| File name under an answer | A file the assistant made. Press it to save it on your device. It can't be fetched after the storage period |

#### Connect conversation window

- **How to open:** **＋ Connect conversation** at the top left.
- **What it does:** puts a Codex conversation you use on a PC into Ieon's list.
- **Steps:**
  1. (Hub) Choose the PC.
  2. Press one conversation in the list. It connects and opens right away.

![Connect conversation window](../images/manual/en/connect.webp)

① PC (on a hub) · ② Conversation to connect · ③ Enter an ID yourself · ④ Close

| Item | Description |
| --- | --- |
| "PC" | Choose it on a hub. Members see only their own PCs. On the PC screen it is empty and there is nothing to choose |
| Conversation list | Recent Codex conversations with title, folder, and last use. Ones already connected say "Connected" |
| **Advanced: enter conversation ID** | When it isn't in the list: enter the Codex conversation ID and a name, then **Connect** |
| **Try again** | Loads the list again when it failed |
| **Close** | Closes the window |

#### New session window

- **How to open:** **＋ New session** at the top left.
- **What it does:** creates a new conversation with its own work folder.
- **Steps:**
  1. Choose the engine and, on a hub, where to run it.
  2. Set the name and permissions.
  3. Press **Create** and send the first question to the new conversation.

![New session window](../images/manual/en/newsess.webp)

① Engine · ② Where · ③ Name · ④ Permissions · ⑤ Count and limit · ⑥ Create

| Item | Description |
| --- | --- |
| "Engine" | Codex, Claude, Antigravity, Grok |
| "Where" | Choose it on a hub. PCs and engine cells can do commands and file work; "Hub (text replies only)" answers in text. A PC that is off is marked "(off)". On the PC screen leave it, and the session is made on this PC |
| "Name" | 2–32 letters, numbers, or - |
| "Permissions" | "Read/write inside work folder (default)", "Read only", or "Full (run commands, internet)". Full is shown only if the admin allows it |
| Current count | How many sessions exist, and the limit |
| **Create** | Adds the session to the list. It really starts with the first question |
| **Close** | Closes without creating |

#### Room create and edit window

- **How to open:** to create, **＋ Room** next to "Rooms" on the left. To edit, **Room settings** in the room.
- **What it does:** brings several AI staff into one room.
- **Steps:**
  1. Set the room name.
  2. Tick the members and choose the lead.
  3. Write shared instructions if you need them, then press **Save**.

![Room create and edit window](../images/manual/en/room-new.webp)

① Room name · ② Members · ③ Lead · ④ Shared guide · ⑤ Save

| Item | Description |
| --- | --- |
| "Room name" | 1–30 characters |
| "Members" | 1–10 AI staff |
| "Lead" | Who answers a question that calls no one. Chosen from the members |
| "Shared instructions (this room's purpose — added before each question)" | The room's purpose or rules. They go in front of every question in this room. Can be empty |
| **Save**, **Cancel** | Save or give up |
| **Delete room** | Shown only when editing. Deletes only the room's history; the staff's conversations stay |

#### Room screen

- **How to open:** press a room under "Rooms" on the left.
- **What it does:** ask several AI staff on one screen and pass answers between them.
- **Steps:**
  1. Ask with `@name`. If you call several, each answers. If you call no one, the lead answers.
  2. If someone should continue from an answer, press **Hand off to another AI staff member**.
  3. Choose who receives it, write a message to include, and hand it off.

![Room screen](../images/manual/en/room.webp)

① Room settings · ② Who answered · ③ Hand off · ④ Call with @name

| Item | Description |
| --- | --- |
| Room name and note | Number of members and the lead |
| Answer bubbles | Show the name of the staff member who answered |
| **Hand off to another AI staff member** | Shows a finished answer to someone else in the room and has them continue |
| **Resend to @…** | Sends again a question that failed because they were busy or off |
| **Room settings** | [Room edit window](#room-create-and-edit-window) |

AI staff do not call each other by themselves. Work passes on only when a person hands it off.

#### Messenger connection wizard

- **How to open:** **Messengers** at the bottom left (PC mode, admin), or **Set up** in the last step of first-time setup.
- **What it does:** connects the first bot of a messenger and registers you as its owner.
- **Steps:** go through the steps below in order.

![Messenger connection wizard 1](../images/manual/en/wizard-pick.webp)

① Messenger and status · ② Advanced · ③ Close

![Messenger connection wizard 2](../images/manual/en/wizard-token.webp)

① How to make the bot · ② Token box · ③ Back · ④ Connect

| Step | Text on the screen | What to do |
| --- | --- | --- |
| 1 | "Which messenger will you use?" | Choose one. Each row shows its status, such as "Not set up" or "Connected" |
| 2 | "Connect …" | Make the bot as shown, enter the token, press **Connect** |
| 3 | "Send this number to the bot" | Send the number to the bot in the messenger, within 10 minutes |
| 4 | "Connected" | Done. Ask the bot right away |

| Item | Description |
| --- | --- |
| Token box | The token from the messenger. Slack and LINE have two boxes. It is not shown again after saving |
| "Skill URL", "Webhook URL" and **Copy** | The address to paste into KakaoTalk or LINE. It contains a secret path, so don't post it anywhere |
| **Get a new number** | When 10 minutes have passed or it was entered wrong several times |
| **Back**, **Close** | Previous step, close the window |
| **Advanced: bot name, multiple bots, allowed users** | Goes to the [Messengers tab](#my-settings--messengers) |

#### Tasks drawer

- **How to open:** **Tasks** at the bottom left, or a task link (`/#task=…`).
- **What it does:** shows approvals, progress, and results from all conversations in one place.
- **Steps:**
  1. Handle the approvals at the top first.
  2. Look at "In progress · needs review".
  3. Open the content with **Details** and the conversation with **To conversation**.

![Tasks drawer](../images/manual/en/tasks.webp)

① Waiting for approval · ② Allow here · ③ Details · ④ To conversation · ⑤ Close

| Item | Description |
| --- | --- |
| "Awaiting approval · human tasks" | **Allow (this time only)**, **Deny**, **Done by me**, **Won't do** right here |
| "In progress · needs review" | Questions not finished, or whose result needs checking |
| "Recent" | Finished questions |
| **Details** | Question, status, engine, time received, answer. "Resume check" tells whether it continued in the same session |
| **To conversation** | Opens that conversation |
| **✕** | Close |

#### Connection settings

- **How to open:** **Connection settings** in the conversation header (**⋯** on a phone).
- **What it does:** handles the name, work mode, connection mode, and history of the one conversation that is open.
- **Steps:**
  1. Open the conversation you want to change first.
  2. Open the section you need and change it. Sections with **Save** are saved only when you press it.
  3. Close with **✕**.

![Connection settings](../images/manual/en/panel.webp)

① Current connection · ② Turn on work mode · ③ Human tasks · ④ AI staff name and role · ⑤ Delete stored history · ⑥ Sleep, delete · ⑦ Codex connection mode

| Item | Description |
| --- | --- |
| "Engine", "Account", "Connection method", "Status" | How this conversation is connected now. For viewing only |
| **Turn on work mode** | Have files edited and commands run, with permission each time ([Chapter 8](#chapter-8-work-mode-and-approvals)) |
| **Human task** | Work not to leave to the AI: "Run any command", "Edit any file", "Request more permissions", or text in a command (up to 20) |
| **AI staff name and role** | Name (1–20 characters, no spaces), icon (one emoji), role |
| **Delete this conversation's server history** | Deletes the questions and answers kept in Ieon. Can't be undone. The original session's history stays |
| **Sleep**, **Delete** | Only for new sessions made in Ieon |
| **Advanced → Codex connection mode** | **Fast replies** (default), **Alternate** (when you also use the conversation in the Codex app), **Shared** (only PCs with a shared server) |
| **Advanced → Conversation ID** | The number to give when reporting a problem |

#### AI will answer this question window

- **How to open:** it appears when you send a question on the PC screen while AI replies are off.
- **What it does:** confirms once that the AI will really answer and use your usage.
- **Steps:**
  1. Read the note.
  2. To send, press **Turn on and send**.

| Item | Description |
| --- | --- |
| **Turn on and send** | Turns AI replies on and sends the question. It doesn't ask again |
| **Cancel** | Doesn't send |

#### Voice window and live bar

- **How to open:** press **🎤** next to the input box. The notice appears only the first time.
- **What it does:** tells you where voice is processed and controls a live conversation.
- **Steps:**
  1. Read the notice and press **OK**.
  2. Speak. For a live conversation, a bar appears at the bottom.
  3. Press **Hang up** when done.

![Voice window and live bar](../images/manual/en/voice.webp)

① Cancel · ② OK

| Item | Description |
| --- | --- |
| "Before using voice", "Before using OpenAI voice" | Tells you which company's servers the voice passes through |
| **OK**, **Cancel** | Start using it, or don't |
| Status in the bar | "Connecting…", "Listening — go ahead", "Waiting for the session's answer…", and so on |
| "… min left" | How long you can still use it today |
| **Mute** | Turns off only your sound for a while |
| **Hang up** | Ends the live conversation |

### Settings screen (`/settings`)

#### Header and tabs

- **How to open:** **Settings** at the bottom left.
- **What it does:** choose what to set, and change the screen language.
- **Steps:**
  1. Choose **My settings** or **Admin**. Members don't see Admin.
  2. Press a tab below. The last tab you opened is remembered.
  3. Press **← Conversations** when done. Most changes are saved right away.

![Header and tabs](../images/manual/en/set-head.webp)

① Conversations · ② Screen language · ③ Log out · ④ My settings, Admin · ⑤ Tabs

| Item | Description |
| --- | --- |
| **← Conversations** | Back to the conversation screen |
| Text next to "Settings" | Where you are ("This PC" or "Hub · address") |
| Language | Screen language, separate for each person. For messenger replies, see [Server language](#admin--register-conversations) |
| **Log out** | Leave |

Who sees which tab:

| Group | Tab | PC mode | Hub admin | Member |
| --- | --- | --- | --- | --- |
| My settings | This PC (PC settings on a hub) | ○ | ○ | ○ own PCs |
| My settings | Work | ○ | ○ | ○ |
| My settings | Account | ○ | ○ | ○ My password only |
| My settings | Messengers | ○ | ○ | ○ Messenger connection only |
| My settings | Assistants | ○ | ○ | ○ |
| My settings | Apps and devices | ○ | ○ | ○ |
| Admin | Register conversations | ○ | ○ | — |
| Admin | Messenger advanced | ○ | ○ | — |
| Admin | Hub security | shown, no use | ○ | — |
| Admin | External programs | ○ | ○ | — |

#### My settings › This PC / PC settings

- **How to open:** **Settings → This PC**. On a hub, **Settings → PC settings**.
- **What it does:** sets one PC's usage mode, AI replies, and the conversations to continue.
- **Steps:**
  1. (Hub) Choose the PC in the "PC" box. A PC that is off says "(disconnected)" and can't be changed.
  2. Check that "Turn on AI replies" is on.
  3. To change work folders or connection modes per conversation, open **Advanced settings**.

![My settings › This PC / PC settings](../images/manual/en/set-pc.webp)

① PC (on a hub) · ② Change usage mode · ③ Turn on AI replies · ④ Codex model · ⑤ Conversations to use · ⑥ Load conversation list

| Item | Description |
| --- | --- |
| "Usage mode" | "This PC only" or "Connect to my hub". Choose and press **Change usage mode** |
| "Turn on AI replies" | While off, questions don't go to this PC's conversations |
| "Codex model for Ieon" | Empty uses the PC's Codex default model. Enter another model name only when you are told the default can't be used |
| **Advanced settings →** Codex conversation table | Conversations that can be continued, their connection mode and work folder. Add with **Add to allowlist**, remove with **Remove** |
| **Advanced settings →** "Codex conversations on that PC" | **Load conversation list**, then **Connect** per row. Same as the [connect conversation window](#connect-conversation-window) |
| **Advanced settings →** "Server Claude conversations" | When a hub engine cell is chosen, connects that cell's Claude conversations |
| **Advanced settings → Antigravity · Grok allowlist** | Enter the engine, session ID, and work folder, then **Add to allowlist** |

#### My settings › Work

- **How to open:** **Settings → Work**.
- **What it does:** handles work folders per staff member and scheduled questions.
- **Steps:**
  1. **Register** a folder by name and path, then attach it with **Set folders** in a staff row.
  2. For a schedule, enter the conversation, time, and question, then press **Create schedule**.

![My settings › Work](../images/manual/en/set-work.webp)

① Folder name and path · ② Register · ③ Set folders · ④ Conversation · ⑤ Daily, interval, once · ⑥ Question to send · ⑦ Create schedule · ⑧ Edit, off, delete

| Item | Description |
| --- | --- |
| "PC · cell" | Shown only on a hub. Which PC's folders to handle |
| "Folders" table and **Register** | A name and the full path on that PC. Up to 30 |
| "Isolation level" in the "AI staff" table | How strictly access outside the chosen folders is really blocked. Differs by engine |
| **Set folders** | One personal folder and up to 10 shared folders (not used / read only / read and write) |
| Schedule: conversation and "Daily / Interval / Once" | Which conversation, and when |
| Schedule: "Daily max", "Question to send" | How many times a day it may send (1–96), and the question |
| **Create schedule** | Saves after a confirmation. Up to 20 schedules |
| **Edit**, **Turn off**, **Turn back on**, **Delete** in the table | Handle existing schedules. After editing, **Save changes** |

#### My settings › Work › Set folders

- **How to open:** **Set folders** on that staff member's row in the "AI staff" table under **Settings → Work**.
- **What it does:** sets which folders one staff member uses, and whether it may only read them or also change them.
- **Steps:**
  1. **Register** the folders first. With no folder registered there is nothing to choose.
  2. Choose one personal folder. The work is done there.
  3. For folders to share, choose "Read only" or "Read and write".
  4. Read the "Isolation level" and press **Save**.

![My settings › Work › Set folders](../images/manual/en/folder.webp)

① Personal folder · ② Shared folders · ③ Save

| Item | Description |
| --- | --- |
| "Personal folder" | The one folder that staff member works in. A new session made in Ieon keeps its own folder, so this doesn't change |
| Not used, read only, or read and write for each folder | Folders several staff members share, up to 10 |
| "Isolation level" | What you choose and **what is really blocked** can differ. It depends on the engine and the PC, so read it before you decide |
| **Save**, **Close** | Save after a confirmation, or stop |

#### My settings › Account

- **How to open:** **Settings → Account**.
- **What it does:** handles engine accounts, usage and limits, OpenAI voice, and your password.
- **Steps:**
  1. (Hub) Choose "Account location".
  2. Open the engine's section, add an account, and log in.
  3. Choose the default account. Detailed steps are in [Chapter 16](#chapter-16-engine-accounts-and-usage).

![My settings › Account](../images/manual/en/set-acct.webp)

① Codex accounts · ② Claude accounts · ③ Antigravity accounts · ④ Grok accounts · ⑤ Usage · limits · ⑥ OpenAI voice

| Item | Description |
| --- | --- |
| **Codex accounts** | Log in, **Log in with API key**, compatible endpoint, "Default account", account per conversation. Up to 5 accounts |
| **Claude accounts** | Works the same way. A Claude login on the server is shared by the hub and all engine cells |
| **Antigravity accounts (for new sessions)**, **Grok accounts (for new sessions)** | Used only for new sessions made in Ieon. If you delete one, sessions made with it can't be continued |
| **Usage · limits** | Questions today and tokens this month per account. Limits apply only to API key accounts |
| "Voice method", **Save key**, "Voice" | OpenAI voice ([Chapter 13](#chapter-13-voice)). The key is checked, saved, and never shown again |
| **Limits, members and models** | Daily maximum (default 30 minutes), hang up when silent (default 60 seconds), maximum per call (default 15 minutes), members can use it |
| "My password" | Changes your hub login password. 10 or more characters. Logins elsewhere end |

Members see only "My password".

#### My settings › Account › Engine account sections

- **How to open:** in **Settings → Account**, open one of the Codex, Claude, Antigravity, or Grok account sections.
- **What it does:** adds accounts for each engine and sets which account questions go out from.
- **Steps:**
  1. Enter a label and press **Add account**.
  2. On the new row, **Log in** or enter an API key.
  3. Choose the "Default account", or choose per conversation in the table below.

![My settings › Account › Engine account sections](../images/manual/en/acct-codex.webp)

① Log in · ② Label · ③ Add account · ④ Default account · ⑤ Account per conversation

| Item | Description |
| --- | --- |
| First row, the default login | The login that PC already uses. If you add nothing, this is used |
| "Account label" | A name to recognize the account by, such as Personal or Work |
| **Add account** | Adds a row. It is not logged in yet |
| **Log in**, **Open approval window** | Log in with a subscription account |
| **Log in with API key**, **Enter API key** | Use an API key, which is billed by use |
| "Compatible endpoint", **Save compatible endpoint** | Use another company's compatible endpoint. Only for new sessions made in Ieon |
| "Default account" | The account for every conversation you haven't set separately |
| "Use default account" in the conversation table | Choose here to use a different account for that conversation only |

#### My settings › Account › Usage and limits

- **How to open:** open **Usage · limits** in **Settings → Account**. You can also get here from the card on a conversation that hit its limit.
- **What it does:** shows how much each account has used and keeps API costs down.
- **Steps:**
  1. Look at today's questions and this month's tokens for each account.
  2. For an API key account, enter limits and press **Save**.

![My settings › Account › Usage and limits](../images/manual/en/acct-usage.webp)

① Account and questions today · ② Daily question and monthly token limits · ③ Save

| Item | Description |
| --- | --- |
| "Questions today", "Tokens this month" | What was used through Ieon. Use in other programs is not included |
| "Daily question limit", "Monthly token limit" | Empty means no limit. They apply only to API key accounts |
| **Save** | Applies from the next question. Over the limit, the question is not sent and a card tells you. It is not sent again by itself |

#### My settings › Account › OpenAI voice

- **How to open:** "OpenAI voice" in the lower part of **Settings → Account**.
- **What it does:** chooses how you speak and listen, and limits OpenAI costs.
- **Steps:**
  1. If the device's built-in voice is enough, leave it. It needs no key and costs nothing.
  2. To use OpenAI, enter a key and press **Save key**.
  3. Choose the "Voice method" and the "Voice".
  4. Open **Limits, members and models** and check the time limits.

![My settings › Account › OpenAI voice](../images/manual/en/acct-voice.webp)

① Voice method · ② OpenAI key · ③ Voice · ④ Daily max · ⑤ Hang up when silent · ⑥ Longest call · ⑦ Members can use it · ⑧ Models

| Item | Description |
| --- | --- |
| "Voice method" | Built-in device, speak once then listen, or live conversation ([Chapter 13](#chapter-13-voice)) |
| "OpenAI API key", **Save key**, **Delete key** | Saved after it is checked. A saved key is never shown again |
| "Voice" | The voice that reads answers |
| "Daily max (min)" | Time you can use in a day. 30 minutes by default |
| "Hang up after silence (sec)" | Ends a live conversation when nobody speaks. 60 seconds by default |
| "Max per call (min)" | Length of one live conversation. 15 minutes by default |
| **Members can use it**, "Member daily max (min)" | Whether members can use this key, and how long each may use it in a day (10 minutes by default) |
| "Live model", "Transcription model", "Read-aloud model" | Normally leave them. Change them only when OpenAI changes its models |

#### My settings › Messengers

- **How to open:** **Settings → Messengers**.
- **What it does:** sets, for each messenger, who you talk with and from which account of yours.
- **Steps:**
  1. Press **Change** on the messenger's row.
  2. Choose "Talk with" and "My account". They apply right away.
  3. To use the bot in a Telegram group, press **Add to a group** and pick the group in Telegram.
  4. To use another bot, enter the messenger, token, and who to talk with in **Add a messenger**, then press **Add bot**.

![My settings › Messengers](../images/manual/en/set-msg.webp)

① Who you talk to · ② Talk with · ③ Add to a group · ④ Add a messenger · ⑤ Advanced settings · ⑥ Access requests · ⑦ Get linking number (members)

| Item | Description |
| --- | --- |
| A row such as "Codex and Claude on Telegram" | One row per messenger, with your name and the bot's name below |
| "Talk with" | Codex and Claude, or a connected assistant |
| "My account" | Your messenger account that wrote to this bot. If "Is this you?" appears, check the name and press **This is me** |
| **Add to a group** (Telegram) | Opens Telegram and adds the bot to the group you pick, as an admin. If it is not an admin, Telegram does not pass group messages to the bot, so it does not answer. If a bot you already added does not answer, remove it and add it again with this button. A bot that talks to Codex or Claude also answers your messages that don't call it |
| **Add a messenger**, **Add bot** | Adds one more bot. Ieon chooses the bot ID |
| **Advanced settings** | Change the token, status, name, role, call names, extra allowed users, reply language, visible range, on or off, **Delete bot**. All have defaults |
| **Allow** in "Access requests" | People who aren't allowed and wrote in the last 24 hours. Allowing them lets them use that bot |
| **Get linking number** in "Messenger connection" | Where members link their account to the shared bot ([12-4](#12-4-link-my-account-to-the-shared-bot-members)) |

#### My settings › Messengers › Add a messenger

- **How to open:** **Add a messenger** in **Settings → Messengers**.
- **What it does:** lets you use one more bot, for example to keep a work bot and an assistant bot apart.
- **Steps:**
  1. Choose the messenger and paste the token you got from it.
  2. Choose who this bot talks with.
  3. Press **Add bot**, then write to the bot once in the messenger.

![My settings › Messengers › Add a messenger](../images/manual/en/msg-add.webp)

① Messenger · ② Token · ③ Talk with · ④ Add bot

| Item | Description |
| --- | --- |
| Messenger | Telegram, Discord, Slack, LINE, and so on |
| "Token" | The text the messenger gave you when you made the bot. Don't enter the token of a bot you already use |
| Who it talks with | Codex/Claude or a connected assistant |
| **Add bot** | That is all. Ieon reads the bot's name and ID by itself |

#### My settings › Messengers › Bot advanced settings

- **How to open:** in **Settings → Messengers**, **Change** on that row → **Advanced settings**.
- **What it does:** changes one bot's token, name, role, people, and visible conversations. You normally don't need to open it.
- **Steps:**
  1. Change only the box you need. It is saved right away.
  2. Only for the token, enter the new one and press **Save**.

![My settings › Messengers › Bot advanced settings](../images/manual/en/msg-adv.webp)

① Change the token · ② Name · ③ Role · ④ Call names · ⑤ Extra allowed users · ⑥ Reply language · ⑦ What this bot can see · ⑧ Turn this bot on · ⑨ Delete bot

| Item | Description |
| --- | --- |
| "Token" | Change it only when the messenger gave you a new one |
| "Status" | Whether it is connected, and the bot's name. The reason is here when it doesn't work |
| "Name" | The name shown in Ieon. The bot's name in the messenger doesn't change |
| "Role" | The role for this bot's staff (made in the [Messenger advanced tab](#admin--messenger-advanced)) |
| "Call names" | Names that call it in a group without @. Separate them with commas |
| "Extra allowed users" | Messenger user IDs of people who may use this bot only. Normally use **Allow** under "Access requests" |
| "Reply language" | The language of this bot's notices. It follows the server language at first |
| "What this bot can see" | "All chats open to messengers" or "Only chosen chats" |
| "Visible existing sessions" | Conversations this bot shows. A conversation chosen here is not shown to other bots |
| **Turn on this bot** | When off, the bot doesn't answer. Its settings stay |
| **Delete bot** | Removes the bot from Ieon. The bot in the messenger stays |

#### My settings › Assistants

- **How to open:** **Personal assistants** at the bottom left, or **Settings → Assistants**.
- **What it does:** connects the assistants you already use and decides whether to use them in messenger chats.
- **Steps:**
  1. The first time, press **Connect Itmaru** and allow it in Itmaru. All assistants connect by themselves, so skip step 2. If there is no button, enter the "Itmaru key" and press **Connect**.
  2. If the assistants found are right, press the one button that connects them all.
  3. When "Connected" appears, press **Open chat** or **Connect a messenger**.

![My settings › Assistants 1](../images/manual/en/asst-start.webp)

① Assistant and status · ② Connect · ③ Itmaru link

![My settings › Assistants 2](../images/manual/en/set-asst.webp)

① Assistant and status · ② Open chat · ③ Connect a messenger · ④ Disconnect · ⑤ Advanced settings · ⑥ Itmaru link

| Item | Description |
| --- | --- |
| Assistant row | Name and status: "Connected", "Not connected", "App disconnected", "Waiting for approval", "Consent needed", "Couldn't connect", "Not registered in Itmaru", "Not supported yet", and so on |
| **Connect Itmaru** (button) | Allow once in Itmaru to connect all your assistants. It disappears once connected |
| **Connect in Itmaru** | Opens the Itmaru screen for connecting an assistant that is not in Itmaru yet |
| **Open chat** | Talk to the assistant on the web |
| **Connect a messenger** | Switch to this assistant in the [Messengers tab](#my-settings--messengers) |
| **Disconnect** | Removes it from every chat and deletes its conversation history in Ieon |
| "Messenger chats" | Groups where someone wrote to the bot. Groups where you called the assistant's own bot are ticked by themselves. Untick one and the assistant stops answering there, and calling it again does not tick it |
| "People who can use it in this room" | Choose others who may use the assistant. Shown only if the assistant supports it, and not for accounts connected with the **Connect Itmaru** button |
| **Advanced settings** | Call names, group conversations (separate from 1:1 by default), maximum rounds of working together, approvals, features checked and not supported |
| **Itmaru link** (folded; **Itmaru settings** for accounts that use the button) | Itmaru address (usually leave it), **Change key** (if you entered a key yourself), **Unlink from Itmaru**. Unlinking disconnects all assistants |

#### My settings › Assistants › Assistant advanced settings

- **How to open:** in **Settings → Assistants**, open **Advanced settings** on a connected assistant's row.
- **What it does:** changes the names that call one assistant in groups and how it works. Normally leave it.
- **Steps:**
  1. Change the box you need.
  2. Look at what is working and what is not available below to see what that assistant can do.

![My settings › Assistants › Assistant advanced settings](../images/manual/en/asst-adv.webp)

① Call names · ② Group conversation · ③ Collaboration limit · ④ Approval

| Item | Description |
| --- | --- |
| "Call names" | It answers to these names in groups. Separate them with commas, up to 5 |
| "Group conversation" | "Separate from 1:1" (recommended) keeps your 1:1 talk out of groups. "Continue from 1:1" uses one conversation |
| "Collaboration limit" | How many times assistants pass work between them, 1–20 |
| Boxes from the assistant, such as approval | Different for each assistant. Only what that assistant lets you change is shown |
| "Checked and working", "Not checked yet", "Not available" | What that assistant can do, such as approvals, files, and long work. Files move to "Checked and working" once you have exchanged one |

#### My settings › Apps and devices

- **How to open:** **Settings → Apps and devices**.
- **What it does:** links PCs and the hub, gets and connects the Ieon App, and disconnects devices.
- **Steps:**
  1. To add a PC, on the hub use **PC connection link → Create link** ([Chapter 4](#chapter-4-connect-a-pc-to-the-hub)).
  2. To use the app, download it and press **Create pairing code** ([Chapter 14](#chapter-14-ieon-app-phone-and-pc)).
  3. Disconnect devices you don't use in the tables.

![My settings › Apps and devices](../images/manual/en/set-apps.webp)

① Create pairing code · ② Server address and code · ③ PC connection link · ④ Connection requests · ⑤ Connected PCs

| Item | Description |
| --- | --- |
| **PC connection link → Create link**, **Copy** | Create it on the hub screen. A link that works once, for 10 minutes |
| **Connection requests → Approve**, **Reject** | For connecting with a 6-digit code. Approve only if the code is the same |
| **Revoke** in the "Devices" table | Disconnects that PC at once. To use it again, connect it anew |
| **Turn on PC connection** | For a hub used only on its server, when you want to add PCs |
| "Get the app" | Download the Android and PC apps |
| **Create pairing code** | Server address and 8-digit code for the app. Once, for 10 minutes |
| **Disconnect** in the app device table | Disconnects that app |
| **Phone notifications** | For the admin. Upload two files so notifications arrive even when the app is closed ([guide](APP_GUIDE.md)) |

#### Hub connection (PC screen)

- **How to open:** **Settings → Apps and devices** on the PC screen, or open a PC connection link on the PC.
- **What it does:** links this PC to the hub and unlinks it.
- **Steps:**
  1. If you opened a link, check the hub address and press **Connect**.
  2. To do it by hand, enter the hub address, press **Connect**, and approve the 6-digit code on the hub.

![Hub connection (PC screen)](../images/manual/en/hub-link.webp)

① Hub address · ② This PC's name · ③ Connect

| Item | Description |
| --- | --- |
| "Connect this PC to the hub?" | Appears when opened from a link. If you didn't create it, press **Cancel** |
| Address box in "Connect to hub" | The hub address, starting with `https://` |
| "This PC's name" | The name shown on the hub. Empty uses the computer name |
| **Reconnect**, **Disconnect** | Unlink for a while and link again. The connection details stay |
| **Forget hub** | Deletes the connection details too. To use it again, connect from the start |

#### Admin › Register conversations

- **How to open:** **Settings → Admin → Register conversations**.
- **What it does:** registers sessions by hand, and sets the new session feature, times, and language.
- **Steps:**
  1. For Codex conversations, the [connect conversation window](#connect-conversation-window) is easier than this.
  2. For another engine's session, open **Register manually**, fill it in, and press **Save**.
  3. For new sessions, open **New session settings** and turn it on. The values below are saved as soon as you change them.

![Admin › Register conversations](../images/manual/en/set-reg.webp)

① Registered conversations · ② Register yourself · ③ Turn on new sessions · ④ Limits · ⑤ Sleep and archive · ⑥ Default permission · ⑦ Allow full · ⑧ Approval card (minutes) · ⑨ Stay signed in (days) · ⑩ Server language

| Item | Description |
| --- | --- |
| "Register sessions manually" table | Registered conversations. Press one to fill the boxes below. Those from the "Install file" are for viewing only |
| **Register manually** | ID (starts with `c_`), name, engine, PC, session ID, where it shows (web / default messenger bot). **Save**, **Delete**, **Enter new** |
| **New session settings** → "Turn on new session creation" | **＋ New session** works only when this is on. For each box, see [New session settings](#admin--register-conversations--new-session-settings) |
| New session limits | Total sessions (default 30), running at once (default 5), and per engine |
| "Sleep after (minutes)", "Archive after (days)" | When unused sessions sleep and are archived (default 30 minutes and 14 days) |
| "Allow choosing full (commands, internet) when creating" | Lets people make sessions that can change things outside the work folder. Turn it on only when needed |
| "When deleting" | Whether to confirm the name once more, and whether to delete the work folder too |
| **Concurrent questions · wait time** | Questions one PC takes at once, "Approval card (minutes)" (15–1440), "Stay signed in (days)" (1–90) |
| "Server language" | Language of messenger bot replies and text the server makes. Separate from the screen language |
| **Back to default** | Returns that section to its first values |

#### Admin › Register conversations › New session settings

- **How to open:** open **New session settings** in **Settings → Admin → Register conversations**.
- **What it does:** lets people make new sessions in Ieon, and sets how many, when they are tidied up, and their permission.
- **Steps:**
  1. Tick "Turn on new session creation". That alone is enough to use it.
  2. The rest have defaults. Change only the box you need and it is saved right away.

| Item | Description |
| --- | --- |
| **Turn on new session creation** | When off, creating one in the **＋ New session** window is refused |
| "Session count limit", "Concurrent processing limit" | How many sessions can exist (30 by default) and how many work at once (5 by default) |
| Limit for each engine | 30 for Codex and 10 each for Claude, Antigravity, and Grok by default |
| "Sleep after (minutes)" | A session unused for this long goes to sleep. 30 minutes by default. A question wakes it |
| "Archive after (days)" | A session unused for this long moves to the archive. 14 days by default |
| "Archive notice (days before)" | How many days before archiving you are told. 3 days by default |
| "Default permission" | The permission already chosen in the new session window |
| "full permission" | When on, sessions with commands and internet can be made. They can change things outside the work folder, so turn it on only when needed |
| "When deleting" | Whether to confirm by name, and whether to delete the work folder too |
| "Work folder" | Where new sessions' folders are made. View only |
| **Back to default** | Puts every box back |

#### Admin › Messenger advanced

- **How to open:** **Settings → Admin → Messenger advanced**.
- **What it does:** handles the allowlist shared by all bots, the KakaoTalk address, and roles.
- **Steps:**
  1. To allow the same person on several bots, enter their user ID in that messenger's box. It is saved right away.
  2. For a role, open **Create · edit roles**, fill it in, and press **Save role**.

![Admin › Messenger advanced](../images/manual/en/set-msgadv.webp)

① Allowed users · ② Skill URL · ③ Relay address · ④ Role ID and name · ⑤ AI role instructions · ⑥ Save role

| Item | Description |
| --- | --- |
| "Messenger common allowed users" | Messenger user IDs of people who may use every bot, separated by commas |
| **KakaoTalk (skill URL · relay)** | **Show** and **Copy** the address for Kakao Open Builder, relay address, callback time limit (default 55 seconds) |
| Role table | Roles you made. Press one to fill the boxes below |
| "Role ID", "Name", "Description" | The ID is 2–32 lowercase letters, numbers, or - |
| "Engines allowed", "Allowed permissions" | Which new sessions a bot with this role may create. Choose at least one |
| "AI role instructions" | Instructions sent with the first question to staff with this role |
| "Default session" | The conversation that answers first in a chat with none chosen |
| **Save role**, **Delete role**, **New role** | A role used by a bot can't be deleted |

#### Admin › Hub security

- **How to open:** **Settings → Admin → Hub security** on the hub. The tab is also on the PC screen, but it is only of use on a hub.
- **What it does:** decides where the hub can be reached from and who may use it.
- **Steps:**
  1. Check "Your current address".
  2. Turn on a method, fill in its values, and press **Save**. Settings that would block you are not saved.
  3. If other people use it too, turn on "Multiple users" and approve requests.

![Admin › Hub security](../images/manual/en/set-hubsec.webp)

① My address now · ② How to restrict · ③ Add my address · ④ Save · ⑤ Create install command · ⑥ Several people · ⑦ Daily question limit · ⑧ Members · ⑨ Codex login for the hub

| Item | Description |
| --- | --- |
| "IP allowlist", "Allowed IPs", **Add my address** | Opens only from the addresses listed, one per line |
| "Cloudflare Access" | Protects it with a Cloudflare login. Needs the team domain and AUD |
| "Tailscale" | Opens only for devices joined by Tailscale |
| **Save**, **Back to default** | Applied right away. Passing any one of the methods turned on is enough |
| **Create install command**, **Copy** | The command that installs Ieon on another server. Works for 1 hour |
| "Multi-user (accept sign-up requests)" | Adds **Sign-up request** to the login screen |
| "Member daily question limit" | The default limit for all members. Empty means no limit |
| Member table | Email, status, PCs, questions today, limit. **Approve**, **Reject**, **Disconnect**, **Turn back on**, **Temporary password**, **Delete** |
| "Codex login (this hub)" | The login for new Codex sessions the hub runs itself |
| "Turn on real runs for hub new sessions" | Lets new sessions the hub runs itself answer |

#### Admin › External programs

- **How to open:** **Settings → Admin → External programs**.
- **What it does:** gives your own program an API key so it can ask questions through Ieon.
- **Steps:**
  1. Enter a program name and press **Issue key**.
  2. **Copy** the key into the program. You can't see it again.
  3. Choose the sessions it may see and press **Save visible sessions**.

![Admin › External programs](../images/manual/en/set-ext.webp)

① Program name · ② Issue key · ③ New key (shown once) · ④ Copy · ⑤ Issued keys and conversations

| Item | Description |
| --- | --- |
| "Program name (e.g. My automation)" | 1–40 characters |
| **Issue key** | Makes a new key |
| "New API key (shown only once)" | The key, with **Copy** and **Close** |
| **Save visible sessions** | Sets the conversations the program may use |
| **Revoke** | Makes the key unusable at once |

### Ieon App screens

The Android app and the PC app have the same screens. Installation is in [Chapter 14](#chapter-14-ieon-app-phone-and-pc).

#### App connect screen

- **How to open:** open the app for the first time, or after disconnecting it.
- **What it does:** connects the app to your Ieon.
- **Steps:**
  1. Press **Create pairing code** on the web screen first.
  2. Enter the server address and pairing code and press **Connect**.

![App connect screen](../images/manual/en/app-pair.webp)

① Server address · ② Pairing code · ③ Connect

| Item | Description |
| --- | --- |
| "Server address" | The address shown on the web. You can leave out `https://` |
| "Pairing code" | 8 digits. Works once, for 10 minutes |
| "Device name" | The name shown in the app device table on the web. You can leave it as it is |
| Language | Language of the app |
| **Privacy Policy** | Opens in a new window |

#### App list screen

- **How to open:** it is the first screen of the app.
- **What it does:** choose rooms and AI staff, and handle notifications and the connection.
- **Steps:**
  1. Press a room or staff member to open it.
  2. If a row shows a notification count or "Needs review", open it first.
  3. To see approvals together, press **☰ Tasks**.

![App list screen](../images/manual/en/app-list.webp)

① New room · ② AI staff · ③ Tasks · ④ Notifications

| Item | Description |
| --- | --- |
| "Rooms", **+ New room** | Room list and a new room |
| AI staff rows | Icon, name, role, engine, PC, and status ("Idle", "Processing", "PC off", "Needs review", or a notification count) |
| **☰ Tasks** | [App tasks screen](#app-tasks-screen) |
| **Refresh** | Loads the list again |
| **🔔 Notifications on / 🔕 Notifications off** | Notifications for answers and approval requests. Content is not included |
| **Disconnect this device** | Deletes the connection details in the app. The conversation history on the server stays |
| "New version … available — download" | Appears when there is a new app. Download it and install over the old one |

#### App conversation screen

- **How to open:** press a staff member in the list.
- **What it does:** ask in one conversation and handle its answers and cards.
- **Steps:**
  1. Write in "Type a question" and press **Send**.
  2. If a permission card appears, read it and press **Allow** or **Deny**.
  3. If there is a file under the answer, press it to get it.

![App conversation screen](../images/manual/en/app-chat.webp)

① Back to list · ② Rename, delete history · ③ Voice input · ④ Type a question · ⑤ Send

| Item | Description |
| --- | --- |
| **←** | Back to the list |
| **✎** | Change the name and icon, **Delete this conversation's server history**. Roles are set on the web |
| **🎤** | Speak instead of typing. The PC app points you to Windows dictation (Windows key + H) |
| **📎** | Choose files for an assistant. Shown only in assistant conversations |
| **Send**, **Stop** | Send, or stop only this question |
| **🔈 Read** | Reads that answer aloud. The switch at the top reads every new answer |
| **Resend** | Sends an unsent question again |
| File under an answer | Press "⬇" to save it, and press it again after saving to open it (the PC app opens the folder) |

#### App room screen

- **How to open:** press a room in the list. For a new one, **+ New room**.
- **What it does:** ask several AI staff together and hand answers on.
- **Steps:**
  1. Press the staff to call, or write `@name`, and ask. If you call no one, the lead answers.
  2. Press **Hand off to another AI staff member** under an answer, choose who receives it, and press **Hand off**.

![App room screen](../images/manual/en/app-room.webp)

① Type a question · ② Send

| Item | Description |
| --- | --- |
| "AI staff to call" | Press one to put @name in the question |
| "→ Sending to …" | Who receives it if you send now |
| Message to include | Words to add when handing off. If empty, it asks them to continue |
| **Resend to …** | Sends again only to those who didn't get it |
| **Room settings** | Name, AI staff (1–10), lead, shared instructions, **Delete this room** |

Live voice conversation doesn't work in rooms. Use it in a 1:1 conversation.

#### App tasks screen

- **How to open:** **☰ Tasks** in the list.
- **What it does:** shows approvals, progress, and results from all conversations together.
- **Steps:**
  1. Handle "Awaiting approval and human tasks" first.
  2. See the question and answer with **Details**, and open the conversation with **To conversation**.

![App tasks screen](../images/manual/en/app-tasks.webp)

① Details · ② To conversation

| Item | Description |
| --- | --- |
| **Allow (this once)**, **Deny** | Answer an approval request |
| **Done by me**, **Won't do** | Record the result of a task handed to you |
| "In progress and needs review", "Recent" | Unfinished questions and finished ones |
| **Stop** | Stops a question in progress |

---

## Part 3 Troubleshooting

Look for the text on the screen in this order: **status → card → message**. Then do what the table says.

### Status text table

The status shown in the conversation list and header.

| Status | Meaning | What to do |
| --- | --- | --- |
| Ready to send | Ready | Ask |
| Before first question | A newly made session | It starts when you send the first question |
| Processing | A question is running | Wait, or press **Stop** |
| Needs review | There is a question whose result is unknown | Settle the "Question needing review" card |
| Asleep · wakes when you ask | A new session at rest | Just ask; it wakes up |
| PC disconnected | The PC or Ieon is off | Turn on the PC and Ieon. On a hub, also check the hub connection on the PC screen |
| Connected to hub · can't send from here | The screen of a PC linked to a hub | Send from the hub screen |
| Claude session off | No Claude Code window is running with the Ieon channel | Start that window again ([Reference Manual](MANUAL_REFERENCE.md)) |
| Shared server off | The server needed for "Shared" is off | Change to "Fast replies" in **Connection settings → Advanced** |

### Card table

| Card | When | What to do |
| --- | --- | --- |
| "OK to run a command?", "OK to edit files?", "OK to use more permissions?" | Permission is needed in work mode | Read it, then **Allow** or **Deny** |
| "Human task" | Work you chose to do yourself | Do it and press **Done by me**, or **Won't do** |
| "Question needing review" | It is unknown whether it ran | Check in the original app, then **It ran** or **It didn't run** |
| "Unsent question" | Not sent because it was busy, over a limit, and so on | Fix the reason and **Resend** |
| "AI replies are off" | AI replies are off | **Turn on AI replies** |
| "PC disconnected" | The PC is off | Turn on the PC and Ieon, then **Check again** |
| "This PC is connected to a hub" | The screen of a PC linked to a hub | **Open hub screen** |
| "This conversation's API account hit its limit" | Over the limit you set | **View or change limits** |
| "The hub needs a Codex login" | A new session the hub runs itself | **Go to login** |
| "This session is archived" | A new session not used for long | **Restore** |
| "This session replies with text only" | A new session the hub runs itself | Give file and command work to a conversation on a PC or engine cell |
| "Claude session is off", "Shared server is off" | A program it needs is off | Do what the status table above says |
| "The assistant isn't connected" | The personal assistant is disconnected | **Open assistant settings** → **Check again** |

### Common messages

| Message | Reason | What to do |
| --- | --- | --- |
| "Not sent because this conversation is open in the Codex app…" | The app is using an "Alternate" conversation | Close only that conversation in the Codex app and send again |
| "Not run because that PC's default Codex model can't be used with the current sign-in (ChatGPT subscription)…" | That account can't use the PC's default model | Enter a usable model in "Codex model for Ieon" in **Settings → This PC (PC settings on a hub)** |
| "That PC isn't connected…", "That PC didn't respond…" | The PC chosen on the hub is off | Turn on the PC and Ieon |
| "On the hub screen, change it with …" | You pressed the AI replies switch on a hub | Turn on "Turn on AI replies" in **Settings → PC settings** |
| The bot isn't connected because the token is not right | The messenger refused the token | Issue the token again and enter it |
| "This screen can't create a Kakao skill URL…" | PC mode has no public address | Connect it on a hub |
| "This assistant can't receive files yet." | That assistant doesn't accept files | Send text |
| "Not sent: the result of your previous message is unknown…" | Ieon can't tell whether the assistant finished the previous message | Check the previous message, then send this again |
| "…: no longer stored. Get it in the assistant app." | The file's storage period is over | Get it in the assistant's app |
| "This browser doesn't support voice input…" | The browser has no voice feature | Open it in Chrome, Edge, or Safari, or add an OpenAI key |
| "Notifications for this site are blocked in your browser…" | Notifications are blocked | Allow them from the lock icon left of the address bar |
| "access denied" | You are in a place that isn't allowed | The admin must open it in Hub security |
| "Too many failed attempts; temporarily locked…" | The password was wrong 5 times | Try again after 15 minutes |

### Known limitations

- Ieon can't send the first message in KakaoTalk. Get late answers with `/last`, and see scheduled answers on the web.
- LINE and KakaoTalk work only in 1:1 chats, and their bots can't send document files.
- The hub doesn't know whether a PC has a shared server. A conversation on a PC without one can still be set to "Shared", but sending is refused. Normally use "Fast replies".
- The count in a member's new session window is for the whole hub, so it may differ from the number on their own PC.
- If you open two Ieon screens at `localhost` on one computer, the logins overwrite each other. Open one of them at `127.0.0.1`.
- There is no iPhone app yet. Antigravity compatible endpoints can't be used yet.

---

## Test evidence and what is not yet verified

**Checked**

| When | What | How |
| --- | --- | --- |
| 2026-12-29 | Every picture in this manual | Opened and captured test PC-mode, hub, and Ieon App screens filled with made-up conversations. No real conversation or account was used |
| 2026-12-29 | Whether Ieon starts by itself when the PC starts | Restarted a real PC and saw Ieon running |
| 2026-12-28 | Real Dots: groups, files, follow-up questions, writing on while it answers, long work, approvals | Tried each in Telegram and all worked |
| 2026-12-28 | The Ieon App on a phone | Used it on a real Android phone |
| 2026-12-25 | The screen names and buttons in this manual | Ran test PC-mode and hub servers and compared the conversation screen, every settings tab, create admin, login, sign-up request, and waiting for approval. The Ieon App screens were compared with the text in the app's source |
| 2026-12-26 | Sending a PNG to the real Dots from Telegram | Dots received and opened it, and when a question was sent with it, summarized the text in the picture correctly |
| 2026-12-25 | Real Dots in a Telegram 1:1 chat | One request returned a text answer and two attached files |
| 2026-11-23 | The flow from installation to asking | Pressed through sign-up, PC connection link, new session, room, role, and external program key with a test hub, test PC, and test accounts |
| 2026-11-23 | Real AI answers | With Codex on a test PC: the first question, **Stop**, **Allow** and **Deny** in work mode, calling and handing off in a room |

**Not yet checked**

| Item | Why |
| --- | --- |
| Duet, Pickle, Muse, Bird | Not registered in Itmaru yet |
| Getting an assistant's files in Discord and Slack | Not tried with real bots yet |
| Real answers from Grok | Not tried because there is no subscription |

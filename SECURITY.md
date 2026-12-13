# Security

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately instead: on GitHub, open the **Security** tab of this repository and choose **Report a vulnerability**. Say what is affected, how to reproduce it and what an attacker could do with it.

You'll get an answer as soon as possible. Once a fix is released, the report can be made public, with credit if you want it.

## Supported versions

Fixes go into the latest release. Please check that the problem still happens there before you report it.

## What counts

terminALL runs shells in its own terminals and types into them, runs Claude Code and Codex in chats and in the background when you approve a step or a task card, can close a session you choose, and keeps an API key in your macOS Keychain if you give it one. Anything that could make it do any of these without your approval, let a web page or another app reach what only terminALL's own window may call, or reveal that key or what your sessions contain, is a vulnerability. [Privacy and local data](README.md#privacy-and-local-data) in the README says what terminALL reads and what it sends.

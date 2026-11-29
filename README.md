# CarGuess 2.0

Online 1v1 car guessing game. Players connect from separate computers using a room code.

## Run locally
1. Install Node.js 18 or newer.
2. Open a terminal in this folder.
3. Run `npm install`
4. Run `npm start`
5. Open `http://localhost:3000`

For two computers on the same Wi-Fi, open `http://YOUR-PC-LAN-IP:3000` on the second computer (allow Node.js through the local firewall if asked).

## Put it online for friends
Deploy this folder to a Node.js host that supports long-lived WebSocket connections (for example Render, Railway, Fly.io, or another Node hosting provider). Set the start command to `npm start`. Share the deployed HTTPS address with your friend. Both players need to open that same address.

This source project is ready to deploy, but it is not publicly hosted automatically. A hosting account and deployment are required for play across the internet.

## Features
- Online two-player rooms with four-character room codes
- Server-managed turns, answers, scores and five-round match
- Personal notes stay in each player's browser and are not sent to the opponent
- Automatic clue search via German Wikipedia's public search API
- No API key required for the demo clue search

## Important notes
- Room state is held in server memory. Restarting the server clears active rooms.
- The clue search returns research links, not a guaranteed car identification. For example, a colour clue such as "British Racing Green" may return several brands and models; it should be treated as a lead, not proof.
- Use only car names and clues you are comfortable sharing with the other player. Do not enter personal information in room names or notes.

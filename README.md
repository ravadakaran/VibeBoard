# VibeBoard

VibeBoard is a team workspace with Google sign-in, invitations, Kanban boards, and collaborative whiteboards.

## Install VibeBoard

- On desktop Chrome or Edge, open VibeBoard and use the browser’s **Install** option.
- On Android, open VibeBoard in Chrome and choose **Install app** from the browser menu.
- On iOS, open VibeBoard in Safari, then choose **Share** → **Add to Home Screen**.

Use `http://localhost:3000` for local desktop testing. Use HTTPS when serving the app to other devices. Signing in, saving board changes, and collaborating still require access to the app’s services.

## Run locally

Use Node.js 24 and an available PostgreSQL database. Create a database named `vibeboard` or use one you already have.

1. Run `npm ci` and copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to your PostgreSQL connection string. Set `AUTH_URL` to the app’s origin. VibeBoard uses it for invitation links. Generate a secret with `npx auth secret` and set `AUTH_SECRET` in `.env`.
3. Create a Google OAuth Web application client. Register `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI. Add the client ID and secret to `.env` as `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`. Add your test Google accounts if your Google app is in testing. [Auth.js Google provider setup](https://authjs.dev/getting-started/providers/google)
4. Set `REALTIME_URL` to `ws://localhost:3010/ws` and generate a separate `REALTIME_SECRET` at least 32 characters long, for example with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
5. Run `npm run db:deploy`, then `npm run dev` and `npm run realtime` in separate terminals. Open [VibeBoard](http://localhost:3000).

Use `npm run typecheck` and `npm run build` to check the project.

## Check workspace access

1. Sign in as the owner, create a workspace, and enter the teammate’s Google email. Copy the generated invitation link. It is valid for seven days.
2. Open the link in a separate browser profile, sign in with the invited account, and accept. Confirm the workspace appears in both accounts and the teammate appears in the owner’s member list.
3. Reopen the invitation and confirm there is still one membership for the teammate. With a third account, confirm that both the invite and the direct workspace URL deny access.
4. On another device, use a test host accessible to both devices and add its exact Google callback URI. Check the workspace creation, copy, acceptance, and reopening flows on a phone and with a keyboard.

## Use a Kanban board

1. Open a workspace and choose **New board**. Any workspace member can create a board or manage its tasks.
2. Choose **New task** or use the add button in a column. Set a title, description, due date, priority, labels, and any workspace members you want to assign. Use commas between labels.
3. Drag a task by its grip into **To Do**, **In Progress**, or **Done**. With a keyboard, focus the grip, press Space or Enter to pick it up, use Left or Right to choose a column, then press Space or Enter again. You can also change **Status** in the task editor. On a phone, swipe the column area or use the column links.
4. Open a task to edit or delete it. Changes are saved to PostgreSQL and appear in teammates’ open boards automatically.

## Discuss a task

Open a Kanban task and choose **Comments**. Workspace members can read and post comments. Authors can edit or remove their own comments, and workspace owners can remove any comment in their workspace. The comments and card counts update for teammates viewing the board.

For an existing database, run `npm run db:deploy` to apply pending migrations before starting the web app and realtime service.

## Check live collaboration

1. Open one board as two workspace members in separate browser profiles. Each account should see the other’s avatar next to **Live**.
2. Create, edit, move, and delete a task in one profile. The other profile should update without a refresh. Move a pointer between columns to see its label in the other profile. Close one profile to see its avatar and cursor disappear.
3. Stop the realtime service. Board edits still save through the app. Start the service again and confirm both views receive the latest board.

PostgreSQL stores tasks and assignments. The realtime service mirrors committed board changes into Yjs documents over WebSockets. Presence and cursor positions are held in memory.

Run the web app and realtime service with the same `AUTH_URL`, `DATABASE_URL`, and `REALTIME_SECRET`. For a separate Render web service, use `npm run realtime`, set `REALTIME_HOST=0.0.0.0`, and point the web app’s `REALTIME_URL` to that service’s public `wss://…/ws` endpoint. The socket checks the app origin and each user’s board membership.

## Use a whiteboard

1. Open a workspace and choose **New whiteboard**. Use the toolbar to place sticky notes, rectangles, ellipses, and diamonds, or draw freehand.
2. With **Select**, drag an item to move it. Select a sticky note and choose **Edit note**, or double-click it. With **Connector**, select two notes or shapes. Connectors follow their endpoints when you move them.
3. Drag empty space or use **Pan** to explore the canvas. Scroll or pinch to zoom, and choose **Fit to content** to find the objects again. With the canvas focused, arrow keys pan and **+** and **−** zoom.
4. Open the same whiteboard in two signed-in workspace accounts. Cursors and drawing previews are visible while collaborators work. Completed edits are saved to PostgreSQL as Yjs documents and return when you reopen the whiteboard or restart the realtime service. During a disconnect, you can still view and navigate the canvas while editing waits for reconnection.

## Review and restore versions

Choose **History** on a Kanban board or whiteboard to preview saved versions. History starts with the current contents when you apply the migration to an existing board. Later saves record the time and, when available, who made the change.

Workspace owners can restore an earlier version. Kanban restore brings back tasks, comments, and assignments for current members. Whiteboard restore brings back canvas items and their connectors. Restoring saves a new version and keeps the previous versions available. Open boards receive the restored contents through realtime sync.

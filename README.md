# VibeBoard

VibeBoard is a team workspace with Google sign-in, invitations, and Kanban boards.

## Run locally

Use Node.js 24 and an available PostgreSQL database. Create a database named `vibeboard` or use one you already have.

1. Run `npm ci` and copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to your PostgreSQL connection string. Set `AUTH_URL` to the app’s origin. VibeBoard uses it for invitation links. Generate a secret with `npx auth secret` and set `AUTH_SECRET` in `.env`.
3. Create a Google OAuth Web application client. Register `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI. Add the client ID and secret to `.env` as `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`. Add your test Google accounts if your Google app is in testing. [Auth.js Google provider setup](https://authjs.dev/getting-started/providers/google)
4. Run `npm run db:deploy`, then `npm run dev`. Open [VibeBoard](http://localhost:3000).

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
4. Open a task to edit or delete it. Changes are saved to PostgreSQL and visible when teammates reopen or refresh the board.

For a database from the first milestone, run `npm run db:deploy` to add the Kanban tables.

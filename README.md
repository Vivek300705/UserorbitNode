# Userorbit for Node (unofficial sample)

A typed Node client for the [Userorbit API](https://docs.userorbit.com/api-reference/introduction): feedback, votes, comments, boards and the roadmap, from your server. One file, no dependencies, Node 18 or later. Built from the public docs by Vivek Kumar Sulaniya. Not affiliated with Userorbit.

```
npm install github:Vivek300705/UserorbitNode
```

```js
import { Userorbit, UserorbitError } from "userorbit-node";

const userorbit = new Userorbit({ apiKey: process.env.USERORBIT_API_KEY });

// With the API key: your team
const [board] = await userorbit.boards();
for await (const item of userorbit.allFeedback({ sortBy: "top", status: "planned" })) {
  console.log(item.feedbackVotesCount, item.title);
}

// As one of your users
const jane = await userorbit.identify({ email: "jane@example.com", name: "Jane", meta: { plan: "pro" } });
try {
  const feedback = await jane.createFeedback({ title: "Dark mode", text: "For late evenings", boardId: board?.id });
  await jane.commentFeedback(feedback.id, "The settings page first, please");
} catch (error) {
  if (!(error instanceof UserorbitError)) throw error;
  console.log(error.status, error.message);
}
```

Also there: `team`, `createFeedback` and `updateFeedback` with the API key; `feedback.list/get/votes/comments/commentCount`, `stages.list/get`, `topics.list/get/votes/comments/create`; for a user `updateFeedback`, `deleteFeedback`, `voteFeedback`, `unvoteFeedback`, `voteTopic`, `unvoteTopic`, `commentTopic`, `followTopic`, `unfollowTopic`, `followsTopic`. `call(path, body)` reaches any other endpoint.

## What it handles for you

- **Two kinds of access.** `identify` returns a client that uses the subscriber's own token, so a vote can't be sent with the team's key by mistake. Keep `jane.token` and use `userorbit.as(token)` later.
- **No doubles.** Userorbit has no idempotency key, so new feedback, comments and topics are not sent again after a lost answer. You get an error with `code: "no_answer"` and can look before you repeat it. Reads, votes and `identify` are repeated, because twice is the same as once.
- **Votes.** A second vote gives `null` and not an error.
- **Rate limits.** After a 429 it waits until the time in `X-RateLimit-Reset`.

## Two things in the docs

- The docs give `https://api.userorbit.com/v1` as the address. On 26 December 2026 `teams.info` and `public/feedback-boards.list` answered 404 there. Userorbit's own widget uses `https://api.userorbit.com/api/v1`, so this client does too. `baseUrl` changes it.
- The docs call the field for a feedback item `feedbackId`, the widget sends it as `id`. This client sends both.

## Tests

`npm test` runs against a local stand-in server. The client has not been used with a real key yet, and the roadmap calls (`stages`, `topics`) come from the docs only: the widget doesn't use them. The types are written by hand from the docs, which have no API file.

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { Userorbit } from "./index.js";

let calls, answers, server, client, baseUrl;
before(async () => {
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ method: req.method, url: req.url, token: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks)) });
    const next = answers.shift() ?? [200, { data: {} }];
    if (next === "lost") return req.socket.destroy();
    res.writeHead(next[0], next[2]).end(typeof next[1] === "string" ? next[1] : JSON.stringify(next[1]));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  client = new Userorbit({ apiKey: "key", baseUrl });
});
after(() => server.close());
beforeEach(() => {
  calls = [];
  answers = [];
});

test("identify() gives a client that acts as the subscriber", async () => {
  answers = [[200, { data: { id: "s1", email: "jane@example.com" }, code: "jwt", isFirstSignin: true }]];
  const jane = await client.identify({ email: "jane@example.com" });
  assert.deepEqual([jane.subscriber.id, jane.token, jane.isFirstSignin], ["s1", "jwt", true]);
  await jane.commentFeedback("f1", "Yes please");
  assert.deepEqual(calls, [
    { method: "POST", url: "/api/v1/public/subscriber.identify", token: "Bearer key", body: { email: "jane@example.com" } },
    { method: "POST", url: "/api/v1/public/feedback-comments.create", token: "Bearer jwt", body: { feedbackId: "f1", id: "f1", text: "Yes please" } },
  ]);
  await client.updateFeedback("f1", { status: "planned" });
  assert.deepEqual([calls[2].url, calls[2].body], ["/api/v1/feedbacks.update", { id: "f1", status: "planned" }]);
});

test("feedback, comments and topics are not made twice after a lost answer", async () => {
  const jane = client.as("jwt");
  const writes = [
    () => client.createFeedback({ title: "a" }),
    () => client.updateFeedback("f1", { status: "planned" }),
    () => client.topics.create({ title: "a", roadmapId: "r", stageId: "s" }),
    () => jane.createFeedback({ title: "a" }),
    () => jane.commentFeedback("f1", "a"),
    () => jane.commentTopic("t1", "a"),
  ];
  for (const write of writes) {
    calls = [];
    answers = ["lost"];
    await assert.rejects(write(), { name: "UserorbitError", code: "no_answer", status: undefined });
    answers = [[500, { error: "x" }]];
    await assert.rejects(write(), { status: 500, message: "x" });
    assert.equal(calls.length, 2);
  }
});

test("reads and votes are repeated, and a second vote is not an error", async () => {
  const jane = client.as("jwt");
  answers = ["lost", [409, { error: "Already voted" }]];
  assert.equal(await jane.voteFeedback("f1"), null);
  assert.equal(calls.length, 2);
  answers = [[400, { error: "Duplicate vote" }], [200, { data: { id: "v1" }, totalVotes: 3 }], [403, { error: "No" }]];
  assert.equal(await jane.voteTopic("t1"), null);
  assert.equal((await jane.voteFeedback("f2")).id, "v1");
  await assert.rejects(jane.voteTopic("t1"), { status: 403, message: "No" });
  answers = [[502, "<html>"], [200, { data: null, team: {} }]];
  assert.equal(await client.topics.get("no-such-topic"), null);
});

test("a 429 waits until the time that Userorbit gives", async () => {
  const reset = Math.ceil(Date.now() / 1000) + 1;
  answers = [[429, { error: "Too many" }, { "x-ratelimit-reset": String(reset) }], [200, { data: { id: "f1" } }]];
  assert.equal((await client.createFeedback({ title: "a" })).id, "f1");
  assert.ok(Date.now() >= reset * 1000 - 5);
});

test("allFeedback() reads every page and gives each item once", async () => {
  const page = (ids) => [200, { data: ids.map((id) => ({ id })), pagination: { count: 5 } }];
  answers = [page(["a", "b"]), page(["b", "c"]), page(["d"])];
  const got = [];
  for await (const item of client.allFeedback({ limit: 2, search: "dark mode" })) got.push(item.id);
  assert.deepEqual(got, ["a", "b", "c", "d"]);
  assert.deepEqual(calls.map((call) => call.url.split("?")[1]), [0, 2, 4].map((offset) => `search=dark+mode&limit=2&offset=${offset}`));
});

test("a request that never left is tried again, also for new feedback", async () => {
  const closed = createServer().listen(0, "127.0.0.1");
  await once(closed, "listening");
  const { port } = closed.address();
  await new Promise((resolve) => closed.close(resolve));
  const started = Date.now();
  await assert.rejects(new Userorbit({ apiKey: "key", baseUrl: `http://127.0.0.1:${port}`, maxRetries: 1 }).createFeedback({ title: "a" }), { code: "no_answer" });
  assert.ok(Date.now() - started >= 450);
});

test("keys with a line break are refused without showing them", () => {
  for (const make of [() => new Userorbit({ apiKey: "SECRET\nX" }), () => client.as("SECRET X"), () => new Userorbit()]) {
    assert.throws(make, (error) => error instanceof TypeError && !String(error.stack).includes("SECRET"));
  }
});

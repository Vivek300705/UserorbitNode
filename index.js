import { setTimeout as sleep } from "node:timers/promises";

export class UserorbitError extends Error {
  constructor(message, { status, code, cause } = {}) {
    super(message, { cause });
    this.name = "UserorbitError";
    this.status = status; // undefined when there was no answer
    this.code = code; // "no_answer", "not_json" or undefined: Userorbit's errors have a text but no code
  }
}

const NEVER_SENT = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"];
// The docs call this field feedbackId, Userorbit's own widget sends it as id. With both, either one is right.
const onFeedback = (feedbackId) => ({ feedbackId, id: feedbackId });
const data = (answer) => answer.data;

class Client {
  #token;
  #options;

  constructor(token, { baseUrl = "https://api.userorbit.com/api/v1", timeout = 30_000, maxRetries = 2 } = {}) {
    // A key with a line break in it would end up in the error that fetch throws, and so in your logs.
    if (typeof token !== "string" || !/^[\x21-\x7e]+$/.test(token)) throw new TypeError(`${this.constructor.name} needs a key or token without spaces or line breaks`);
    this.#token = token;
    this.#options = { baseUrl, timeout, maxRetries };
  }

  boards() {
    return this.call("public/feedback-boards.list").then(data);
  }

  feedback = {
    /** One page: { data, pagination }. */
    list: ({ sortBy, status, boardId, search, limit, offset } = {}) => {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries({ sortBy, status, boardId, search, limit, offset })) if (value !== undefined) query.set(name, value);
      return this.call(`public/feedbacks.list?${query}`);
    },
    get: (feedback) => this.call("public/feedbacks.info", typeof feedback === "string" ? onFeedback(feedback) : feedback).then(data),
    votes: (feedbackId) => this.call("public/feedback-votes.info", onFeedback(feedbackId)).then(data),
    comments: (feedbackId, page) => this.call("public/feedback-comments.list", { ...page, ...onFeedback(feedbackId) }),
    commentCount: (feedbackId) => this.call("public/feedback-comments.count", onFeedback(feedbackId)).then((answer) => answer.data.count),
  };

  /** All feedback, page by page. */
  async *allFeedback({ limit = 100, ...filter } = {}) {
    // New feedback moves the pages while you read, so an item can come twice
    const seen = new Set();
    for (let offset = 0; ; ) {
      const page = await this.feedback.list({ ...filter, limit, offset });
      for (const item of page.data) {
        if (!seen.has(item.id)) yield item;
        seen.add(item.id);
      }
      offset += page.data.length;
      if (!page.data.length || offset >= page.pagination.count) return;
    }
  }

  stages = {
    list: (roadmapId, options) => this.call("public/stages.list", { ...options, roadmapId }).then(data),
    /** { data, topics, pagination } */
    get: (stageId, page) => this.call("public/stages.info", { ...page, stageId }),
  };

  topics = {
    list: (filter) => this.call("public/topics.list", filter),
    /** By id or by the last part of its address. Null when it doesn't exist. */
    get: (id) => this.call("public/topics.info", { id }).then(data),
    votes: (id) => this.call("public/topic-votes.info", { id }).then(data),
    comments: (id, sort) => this.call("public/topic-comments.list", { ...sort, id }),
    /** Not repeated after a lost answer. */
    create: (topic) => this.call("public/topics.create", topic, { repeatable: false }).then(data),
  };

  /**
   * Any other endpoint, such as call("zapier.subscribe", { target_url, event }, { repeatable: false }).
   * Repeatable means: sending it twice does no harm.
   */
  async call(path, body = {}, { repeatable = true } = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#once(path, body);
      } catch (error) {
        const lost = error.code === "no_answer" || error.status >= 500;
        const again = error.status === 429 || NEVER_SENT.includes(error.cause?.cause?.code) || (repeatable && lost);
        if (!again || attempt >= this.#options.maxRetries) throw error;
        await sleep(error.retryAfter ?? 1000 * 2 ** attempt * (0.5 + Math.random()));
      }
    }
  }

  async #once(path, body) {
    let response, text;
    try {
      response = await fetch(`${this.#options.baseUrl}/${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.#token}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(this.#options.timeout),
      });
      text = await response.text(); // read here, so an answer that breaks off counts as lost
    } catch (cause) {
      throw new UserorbitError(`No answer from Userorbit: ${cause.message}`, { code: "no_answer", cause });
    }
    const { status, ok, headers } = response;
    let answer;
    try {
      answer = JSON.parse(text);
    } catch (cause) {
      if (ok) throw new UserorbitError("Userorbit answered with something that is not JSON", { status, code: "not_json", cause });
    }
    if (ok) return answer;
    const error = new UserorbitError(answer?.error ?? answer?.message ?? `Userorbit answered ${status}`, { status });
    const reset = headers.get("x-ratelimit-reset");
    if (status === 429 && reset) Object.defineProperty(error, "retryAfter", { value: Math.min(Math.max(reset * 1000 - Date.now(), 0) || 1000, 60_000) });
    throw error;
  }
}

/** Your server, with an API key. */
export class Userorbit extends Client {
  #options;

  constructor({ apiKey, ...options } = {}) {
    super(apiKey, options);
    this.#options = options;
  }

  team() {
    return this.call("teams.info").then(data);
  }

  /** Create feedback for a customer. Not repeated after a lost answer: Userorbit can't tell a repeat from new feedback. */
  createFeedback(feedback) {
    return this.call("feedbacks.create", feedback, { repeatable: false }).then(data);
  }

  /** Not repeated after a lost answer either: a changed status can notify people. */
  updateFeedback(id, changes) {
    return this.call("feedbacks.update", { ...changes, id }, { repeatable: false }).then(data);
  }

  /** Finds or makes the subscriber with this email, and gives a client that acts as them. */
  async identify(person) {
    const { data: subscriber, code: token, isFirstSignin } = await this.call("public/subscriber.identify", person);
    return Object.assign(this.as(token), { subscriber, token, isFirstSignin });
  }

  /** A client for a token from an earlier identify(). Tokens last 90 days. */
  as(token) {
    return new Subscriber(token, this.#options);
  }
}

/** One of your users. Made by identify() or as(). */
export class Subscriber extends Client {
  /** Not repeated after a lost answer. */
  createFeedback(feedback) {
    return this.call("public/feedbacks.create", feedback, { repeatable: false }).then(data);
  }
  updateFeedback(feedbackId, changes) {
    return this.call("public/feedbacks.update", { ...changes, ...onFeedback(feedbackId) }, { repeatable: false }).then(data);
  }
  deleteFeedback(feedbackId) {
    return this.call("public/feedbacks.delete", onFeedback(feedbackId), { repeatable: false });
  }
  /** Null when they had voted already. */
  voteFeedback(feedbackId) {
    return this.call("public/feedback-votes.create", onFeedback(feedbackId)).then(data, votedAlready);
  }
  unvoteFeedback(feedbackId) {
    return this.call("public/feedback-votes.delete", onFeedback(feedbackId));
  }
  commentFeedback(feedbackId, text) {
    return this.call("public/feedback-comments.create", { ...onFeedback(feedbackId), text }, { repeatable: false }).then(data);
  }
  /** Null when they had voted already. */
  voteTopic(id) {
    return this.call("public/topic-votes.create", { id }).then(data, votedAlready);
  }
  unvoteTopic(id) {
    return this.call("public/topic-votes.delete", { id });
  }
  commentTopic(id, text, { parentId, source } = {}) {
    return this.call("public/topic-comments.create", { id, text, parentId, source }, { repeatable: false }).then(data);
  }
  topicCommentCount(id) {
    return this.call("public/topic-comments.count", { id }).then(data);
  }
  followTopic(id) {
    return this.call("public/topics.subscribe", { id }).then(data);
  }
  unfollowTopic(id) {
    return this.call("public/topics.unsubscribe", { id }).then(data);
  }
  followsTopic(id) {
    return this.call("public/topics-subscriber.info", { id }).then((answer) => answer.data.isSubscribed);
  }
}

// The docs give 409 for feedback and only the text "Duplicate vote" for topics
function votedAlready(error) {
  if (error.status === 409 || /duplicate vote/i.test(error.message)) return null;
  throw error;
}

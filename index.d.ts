/** Written from the examples and field lists in Userorbit's docs: they have no API file. */
export type FeedbackStatus = "in_review" | "in_progress" | "planned" | "completed" | "closed";
export type Priority = "low" | "medium" | "high" | "urgent";
export type Meta = Record<string, unknown>;

export interface Person {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}
export interface SubscriberData extends Person {
  source: string;
  meta: Meta;
  createdAt: string;
  lastUpdated: string;
}
export interface Board {
  id: string;
  name: string;
  slug: string;
  description: string;
  teamId: string;
  order: number;
  meta: { isPublic: boolean; allowPublicSubmissions: boolean; requireModeration: boolean; color: string };
  feedbackCount: number;
  createdAt: string;
}
export interface Feedback {
  id: string;
  urlId: string;
  url: string;
  title: string;
  text: string;
  status: FeedbackStatus;
  priority: Priority;
  boardId?: string | null;
  creatorId: string;
  teamId: string;
  feedbackVotesCount: number;
  feedbackCommentsCount: number;
  /** Null while it waits for approval. */
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  lastModifiedById?: string | null;
  lastModifiedBy?: unknown;
  meta?: Meta;
  board?: { id: string; name: string; slug: string };
  subscriber?: Person & Partial<SubscriberData>;
  tags?: { id: string; name: string; color: string }[];
}
export interface FeedbackComment {
  id: string;
  text: string;
  feedbackId: string;
  subscriberId: string;
  subscriber: Person;
  isPrivate: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface Stage {
  id: string;
  name: string;
  roadmapId: string;
  order: number;
  meta: { isPrivate: boolean; disableModeration: boolean; color: string };
  createdAt: string;
  updatedAt: string;
}
export interface Topic {
  id: string;
  urlId: string;
  url: string;
  title: string;
  description: string;
  text: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  roadmapId: string;
  stageId: string;
  subscriberId: string;
  voteCount: number;
  commentCount: number;
  visits?: number;
  stage?: { id: string; name: string; order: number };
  meta: Meta;
}
export interface TopicComment {
  id: string;
  text: string;
  topicId: string;
  creatorId: string;
  parentId: string | null;
  source: string;
  createdAt: string;
  subscriber: Person;
  replies?: (Pick<TopicComment, "id" | "text" | "parentId" | "createdAt" | "subscriber"> & Partial<TopicComment>)[];
}

export interface FeedbackFilter {
  sortBy?: "newest" | "top" | "trending";
  status?: FeedbackStatus;
  boardId?: string;
  search?: string;
  /** 1 to 100. */
  limit?: number;
}
export interface Direction {
  direction?: "ASC" | "DESC";
}

export interface ClientOptions {
  /** Default https://api.userorbit.com/api/v1. The docs leave out /api, see the README. */
  baseUrl?: string;
  /** Milliseconds for one try. Default 30000. */
  timeout?: number;
  /** Default 2. */
  maxRetries?: number;
}

export class UserorbitError extends Error {
  /** HTTP status. Undefined when there was no answer. */
  status?: number;
  code?: "no_answer" | "not_json";
}

declare class Client {
  boards(): Promise<Board[]>;
  feedback: {
    list(filter?: FeedbackFilter & { offset?: number }): Promise<{ data: Feedback[]; pagination: { offset: number; limit: number; count: number } }>;
    /** Give the id, or { urlId } with the short one from the address. */
    get(feedback: string | { urlId: string }): Promise<Feedback>;
    votes(feedbackId: string): Promise<{ count: number; feedbackId: string; hasVoted: boolean | null; voteId?: string | null }>;
    comments(
      feedbackId: string,
      page?: Direction & { limit?: number; offset?: number; sort?: "createdAt" | "updatedAt" },
    ): Promise<{ data: FeedbackComment[]; pagination: { total: number; limit: number; offset: number } }>;
    commentCount(feedbackId: string): Promise<number>;
  };
  /** All feedback, page by page, each one once. */
  allFeedback(filter?: FeedbackFilter): AsyncGenerator<Feedback, void>;
  stages: {
    list(roadmapId: string, options?: { includePrivate?: boolean }): Promise<Stage[]>;
    get(
      stageId: string,
      page?: Direction & { limit?: number; offset?: number; sort?: "createdAt" | "updatedAt" | "title" | "voteCount" },
    ): Promise<{
      data: Stage & { topicCount: number };
      topics: Pick<Topic, "id" | "title" | "description" | "voteCount" | "commentCount" | "createdAt" | "updatedAt">[];
      pagination: { total: number; limit: number; offset: number };
    }>;
  };
  topics: {
    list(filter: Direction & { roadmapId: string; stageId: string; sort?: "createdAt" | "updatedAt" | "title" }): Promise<{ data: Topic[]; pagination: { offset: number; limit: number } }>;
    /** By id or by the last part of its address. Null when it doesn't exist. */
    get(id: string): Promise<Topic | null>;
    votes(id: string): Promise<{ count: number; isSubscriberVoted: boolean }>;
    /** Without an id: the comments on all topics. */
    comments(id?: string, sort?: Direction & { sort?: "createdAt" | "updatedAt" }): Promise<{ data: TopicComment[]; pagination: { offset: number; limit: number } }>;
    /** Not repeated after a lost answer. `name` and `email` are for anonymous topics, with an API key. */
    create(topic: { title: string; roadmapId: string; stageId: string; description?: string; text?: string; meta?: Meta; name?: string; email?: string }): Promise<Topic>;
  };
  /** Any other endpoint. Repeatable (the default) means: sending it twice does no harm. */
  call<T = any>(path: string, body?: object, options?: { repeatable?: boolean }): Promise<T>;
}

export class Userorbit extends Client {
  constructor(options: ClientOptions & { apiKey: string });
  team(): Promise<{ id: string; name: string; subdomain: string; createdAt?: string }>;
  /** Create feedback for a customer. Not repeated after a lost answer: Userorbit can't tell a repeat from new feedback. */
  createFeedback(feedback: {
    title: string;
    text?: string;
    status?: FeedbackStatus;
    priority?: Priority;
    creatorEmail?: string;
    creatorName?: string;
    meta?: Meta;
  }): Promise<Feedback>;
  /** Not repeated after a lost answer either: a changed status can notify people. */
  updateFeedback(id: string, changes: { status?: FeedbackStatus; priority?: Priority }): Promise<Feedback>;
  /** Finds or makes the subscriber with this email, and gives a client that acts as them. */
  identify(person: { email: string; name?: string; meta?: Meta }): Promise<Subscriber & { subscriber: SubscriberData; token: string; isFirstSignin: boolean }>;
  /** A client for a token from an earlier identify(). Tokens last 90 days. */
  as(token: string): Subscriber;
}

/** One of your users. Made by identify() or as(). */
export class Subscriber extends Client {
  constructor(token: string, options?: ClientOptions);
  /** Not repeated after a lost answer. */
  createFeedback(feedback: { title: string; text?: string; type?: string; boardId?: string; meta?: Meta }): Promise<Feedback>;
  updateFeedback(feedbackId: string, changes: { title?: string; text?: string; boardId?: string; type?: string; meta?: Meta }): Promise<Feedback>;
  deleteFeedback(feedbackId: string): Promise<{ success: boolean; feedbackId: string }>;
  /** Null when they had voted already. */
  voteFeedback(feedbackId: string): Promise<{ id: string; feedbackId: string; subscriberId: string; createdAt: string } | null>;
  unvoteFeedback(feedbackId: string): Promise<{ success: boolean; totalVotes: number }>;
  commentFeedback(feedbackId: string, text: string): Promise<FeedbackComment>;
  /** Null when they had voted already. */
  voteTopic(id: string): Promise<{ id: string; topicId: string; creatorId: string; createdAt: string } | null>;
  unvoteTopic(id: string): Promise<{ ok: boolean }>;
  commentTopic(id: string, text: string, options?: { parentId?: string; source?: string }): Promise<TopicComment>;
  topicCommentCount(id: string): Promise<number>;
  followTopic(id: string): Promise<{ topicSubscriber: { id: string; topicId: string; subscriberId: string; createdAt: string }; ok: boolean }>;
  unfollowTopic(id: string): Promise<{ ok: boolean }>;
  followsTopic(id: string): Promise<boolean>;
}

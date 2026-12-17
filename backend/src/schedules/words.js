// The words a section uses for going live and coming down. Packages and
// destinations publish / unpublish; categories activate / deactivate. An
// adapter may set `words`; anything it leaves out uses these defaults, which
// keep the original package wording exactly.
const DEFAULT_WORDS = {
  Publish: "Publish",
  publish: "publish",
  Unpublish: "Unpublish",
  unpublish: "unpublish",
  Published: "Published",
  published: "published",
  Unpublished: "Unpublished (set to draft)",
  unpublishedByHand: "unpublished",
  live: "live",
  aDraft: "a draft",
  draft: "draft",
};

export const wordsFor = (adapter) => ({ ...DEFAULT_WORDS, ...(adapter?.words || {}) });

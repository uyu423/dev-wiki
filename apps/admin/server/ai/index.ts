// What the server uses. See README.md in this folder.
export { createModel, modelFromEnv, type Model, type ModelOptions } from './client.ts';
export { AI_ERRORS, AiError, type AiErrorCode } from './errors.ts';
export { type Unsupported } from './grounding.ts';
export { guidesFor } from './guides.ts';
export { findRecord, type Pair } from './record.ts';
export { suggestPlace, suggestTitles, type Line, type PlaceSuggestions, type TitleSuggestions } from './suggest.ts';
export {
  acceptProposals,
  translateAll,
  translatePost,
  type Existing,
  type Outcome,
  type Part,
  type PostText,
  type Problem,
  type Progress,
  type Target,
  type TranslateOptions,
  type Translation,
} from './translate.ts';
export { MAX_TEXT, refine, SAME_TOPIC, similarPosts, writeDraft, type Draft, type Kind, type Refined, type SimilarPost } from './write.ts';

/**
 * `liweneval-dsh/skill` — expose the bundled `liweneval-verify` skill when
 * `ctx.skills` is mounted.
 *
 * @module liweneval-dsh/skill
 */
import { Context } from "@deepseek-ai/cordis";
export declare const name = "liweneval-skill";
export declare const inject: string[];
export declare const SKILL_NAME = "liweneval-verify";
export declare function apply(ctx: Context): void;
export declare function loadSkillDocument(): {
  description: string;
  whenToUse: string;
  content: string;
  path?: string;
};
//# sourceMappingURL=skill.d.ts.map
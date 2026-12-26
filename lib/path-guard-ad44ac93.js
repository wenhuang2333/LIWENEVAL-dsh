import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { t as LiwenEvalError } from "./errors-55db69e0.js";
// src/path-guard.ts
/**
* Workspace path sandbox blocking lexical traversal and symlink escapes.
*
* @module liweneval-dsh/path-guard
*/
const WINDOWS_DRIVE = /^[A-Za-z]:/;
async function canonicalizeWorkspaceRoot(root) {
	if (typeof root !== "string" || root.trim() === "" || root.includes("\0")) throw new LiwenEvalError("A non-empty workspace root is required", "LIWENEVAL_WORKSPACE_REQUIRED");
	let canonical;
	try {
		canonical = await realpath(path.resolve(root));
	} catch (err) {
		throw new LiwenEvalError(`Workspace root is not accessible: ${root}`, "LIWENEVAL_WORKSPACE_REQUIRED", { cause: err });
	}
	if (!(await stat(canonical).catch((err) => {
		throw new LiwenEvalError(`Workspace root is not accessible: ${root}`, "LIWENEVAL_WORKSPACE_REQUIRED", { cause: err });
	})).isDirectory()) throw new LiwenEvalError(`Workspace root is not a directory: ${root}`, "LIWENEVAL_WORKSPACE_REQUIRED");
	return canonical;
}
async function validateWorkspaceRelativePath(workspaceRoot, relativePath) {
	const canonicalRoot = await canonicalizeWorkspaceRoot(workspaceRoot);
	if (typeof relativePath !== "string" || relativePath.length === 0 || relativePath.includes("\0") || isAbsoluteLike(relativePath)) throwOutside(relativePath, canonicalRoot, "invalid or absolute path");
	const normalizedRelativePath = tryNormalizeRelativePath(relativePath);
	if (normalizedRelativePath === void 0) throwOutside(relativePath, canonicalRoot, "traversal or empty path");
	const absolutePath = path.resolve(canonicalRoot, normalizedRelativePath);
	if (!isPathWithin(canonicalRoot, absolutePath)) throwOutside(relativePath, canonicalRoot, "lexical escape");
	if (!isPathWithin(canonicalRoot, await realpathOrNearest(absolutePath).catch((err) => {
		throw new LiwenEvalError(`Unable to resolve path inside workspace: ${relativePath}`, "LIWENEVAL_PATH_OUTSIDE_WORKSPACE", { cause: err });
	}))) throwOutside(relativePath, canonicalRoot, "symlink escape");
	return {
		absolutePath,
		normalizedRelativePath
	};
}
function tryNormalizeRelativePath(relativePath) {
	if (typeof relativePath !== "string" || relativePath.length === 0 || relativePath.includes("\0")) return;
	if (isAbsoluteLike(relativePath)) return void 0;
	const segments = relativePath.replaceAll("\\", "/").split("/");
	const safe = [];
	for (const segment of segments) {
		if (segment === "" || segment === ".") continue;
		if (segment === "..") return void 0;
		safe.push(segment);
	}
	return safe.length === 0 ? void 0 : safe.join("/");
}
function isAbsoluteLike(candidate) {
	return path.isAbsolute(candidate) || WINDOWS_DRIVE.test(candidate) || candidate.startsWith("\\\\");
}
function isPathWithin(parent, child) {
	const relative = path.relative(parent, child);
	if (relative === "") return true;
	return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
async function realpathOrNearest(target) {
	let current = target;
	const missing = [];
	for (;;) try {
		const resolved = await realpath(current);
		return missing.length === 0 ? resolved : path.join(resolved, ...missing.slice().reverse());
	} catch (err) {
		const code = err.code;
		if (code !== "ENOENT" && code !== "ENOTDIR") throw err;
		const parent = path.dirname(current);
		if (parent === current) throw err;
		missing.push(path.basename(current));
		current = parent;
	}
}
function throwOutside(relativePath, canonicalRoot, reason) {
	throw new LiwenEvalError(`Path ${JSON.stringify(relativePath)} is outside workspace ${canonicalRoot} (${reason})`, "LIWENEVAL_PATH_OUTSIDE_WORKSPACE");
}
export { tryNormalizeRelativePath as n, validateWorkspaceRelativePath as r, canonicalizeWorkspaceRoot as t };

//# sourceMappingURL=path-guard-ad44ac93.js.map
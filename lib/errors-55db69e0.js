// src/errors.ts
var LiwenEvalError = class extends Error {
	code;
	details;
	constructor(message, code, options) {
		super(message, options?.cause === void 0 ? void 0 : { cause: options.cause });
		this.name = "LiwenEvalError";
		this.code = code;
		this.details = options?.details;
	}
};
function isAbortError(err) {
	return err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
}
function describeError(err) {
	if (err instanceof LiwenEvalError) return `[${err.code}] ${err.message}`;
	if (err instanceof Error) return err.message;
	return String(err);
}
export { describeError as n, isAbortError as r, LiwenEvalError as t };

//# sourceMappingURL=errors-55db69e0.js.map
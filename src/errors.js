// src/errors.js
//
// One error type for everything symptomkit refuses, with every problem
// listed — so a form can show them all at once, not one per submit.

/**
 * @typedef {object} Problem
 * @property {string} path where it is, e.g. "symptoms.pain" or "medications[0].id"
 * @property {string} code machine-readable, e.g. "OUT_OF_RANGE"
 * @property {string} message for developers (not for patients — translate codes in your UI)
 */

export class DiaryError extends Error {
  /**
   * @param {string} message
   * @param {Problem[]} [problems]
   */
  constructor(message, problems = []) {
    super(problems.length ? `${message}\n${problems.map((p) => `  ${p.path || "(value)"}: ${p.message}`).join("\n")}` : message);
    this.name = "DiaryError";
    /** @type {Problem[]} */
    this.problems = problems;
  }
}

/** Collects problems while checking something. */
export function problems() {
  /** @type {Problem[]} */
  const list = [];
  return {
    list,
    /** @param {string} path @param {string} code @param {string} message */
    add(path, code, message) {
      list.push({ path, code, message });
    },
    get ok() {
      return list.length === 0;
    },
  };
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
export const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

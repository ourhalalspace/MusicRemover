#!/usr/bin/env node
"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function sha256Buffers(bufs) {
  const h = crypto.createHash("sha256");
  for (const b of bufs) h.update(b);
  return h.digest("hex");
}

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === ".git" || ent.name === "node_modules") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

/* ---------- Zero-dependency JS Tokenizer & Lexical Scope (no-undef) Verifier ---------- */
const JS_KEYWORDS = new Set([
  "await", "break", "case", "catch", "class", "const", "continue", "debugger",
  "default", "delete", "do", "else", "enum", "export", "extends", "false",
  "finally", "for", "function", "if", "import", "in", "instanceof", "let",
  "new", "null", "of", "return", "super", "switch", "this", "throw", "true",
  "try", "typeof", "var", "void", "while", "with", "yield", "async", "arguments",
  "get", "set", "static", "from", "as"
]);

const REGEX_PREV_KEYWORDS = new Set([
  "return", "typeof", "in", "of", "throw", "case", "new", "delete", "void",
  "else", "do", "yield", "await", "instanceof"
]);

const REGEX_PREV_PUNCTS = new Set([
  "(", "[", "{", "=", ",", ";", ":", "!", "?", "&", "|", "&&", "||", "??",
  "+", "-", "*", "%", "^", "~", "<", ">", "<=", ">=", "==", "!=", "===", "!==",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "=>", "..."
]);

const KNOWN_GLOBALS = new Set([
  "window", "self", "globalThis", "top", "document", "navigator", "location", "history",
  "localStorage", "sessionStorage", "caches", "indexedDB", "crypto", "performance", "console",
  "fetch", "Request", "Response", "Headers", "URL", "Blob", "File", "DataView", "ArrayBuffer",
  "SharedArrayBuffer", "Uint8Array", "Uint16Array", "Uint32Array", "Int8Array", "Int16Array",
  "Int32Array", "Float32Array", "Float64Array", "Promise", "Map", "Set", "WeakMap", "WeakSet",
  "TextEncoder", "TextDecoder", "AudioContext", "webkitAudioContext", "OfflineAudioContext",
  "AudioEncoder", "AudioData", "Worker", "MutationObserver", "IntersectionObserver",
  "AbortController", "DOMException", "Event", "CustomEvent", "Notification", "MediaMetadata",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame",
  "cancelAnimationFrame", "confirm", "alert", "matchMedia", "getSelection", "importScripts",
  "postMessage", "onmessage", "onerror", "addEventListener", "removeEventListener",
  "module", "exports", "require", "__dirname", "__filename", "process", "Buffer",
  "Math", "Number", "String", "Boolean", "Object", "Array", "Date", "JSON", "RegExp", "Symbol",
  "Error", "RangeError", "TypeError", "SyntaxError", "ReferenceError", "Proxy", "Reflect",
  "Infinity", "NaN", "undefined", "isFinite", "isNaN", "parseFloat", "parseInt",
  "encodeURIComponent", "decodeURIComponent", "encodeURI", "decodeURI", "atob", "btoa",
  // MusicRemover documented cross-script globals
  "ASSET_V", "VPTheme", "MRModels", "Exporter", "Mp4Mux", "ZipStore", "Vp9Webm",
  "VPDiag", "VPMobile", "VPConvenience", "SpPipeline", "DspPool", "FirstProc",
  "VPMediaCoordinator", "VPStudio", "VPStudioHost", "Dsp", "SpStages", "ort", "lamejs"
]);

function tokenizeJs(src) {
  const toks = [];
  let i = 0, line = 1;
  const n = src.length;
  if (src.startsWith("#!")) {
    while (i < n && src[i] !== "\n") i++;
  }
  const prevSig = () => (toks.length ? toks[toks.length - 1] : null);
  const canStartRegex = () => {
    const p = prevSig();
    if (!p) return true;
    if (p.type === "kw" && REGEX_PREV_KEYWORDS.has(p.val)) return true;
    if (p.type === "punct" && REGEX_PREV_PUNCTS.has(p.val)) return true;
    return false;
  };
  const isIdStart = (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_" || c === "$";
  const isIdPart = (c) => isIdStart(c) || (c >= "0" && c <= "9");

  while (i < n) {
    const ch = src[i];
    if (ch === "\n") { line++; i++; continue; }
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f") { i++; continue; }
    // Line comment
    if (ch === "/" && src[i + 1] === "/") {
      i += 2;
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    // Block comment
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i += 2;
      continue;
    }
    // Regex literal
    if (ch === "/" && canStartRegex()) {
      const startLine = line;
      i++;
      let inClass = false;
      while (i < n) {
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === "[") inClass = true;
        else if (src[i] === "]") inClass = false;
        else if (src[i] === "/" && !inClass) { i++; break; }
        else if (src[i] === "\n") { line++; break; }
        i++;
      }
      while (i < n && /[a-z]/i.test(src[i])) i++;
      toks.push({ type: "lit", val: "/re/", line: startLine });
      continue;
    }
    // Single/double string
    if (ch === '"' || ch === "'") {
      const quote = ch, startLine = line;
      i++;
      while (i < n && src[i] !== quote) {
        if (src[i] === "\\") { if (src[i + 1] === "\n") line++; i += 2; continue; }
        if (src[i] === "\n") line++;
        i++;
      }
      i++;
      toks.push({ type: "lit", val: "str", line: startLine });
      continue;
    }
    // Template literal (preserve ${...} expressions as normal tokens)
    if (ch === "`") {
      const startLine = line;
      i++;
      toks.push({ type: "lit", val: "tpl", line: startLine });
      let exprDepth = 0;
      while (i < n) {
        if (src[i] === "\\") { if (src[i + 1] === "\n") line++; i += 2; continue; }
        if (src[i] === "\n") { line++; i++; continue; }
        if (src[i] === "`" && exprDepth === 0) { i++; break; }
        if (src[i] === "$" && src[i + 1] === "{") {
          i += 2;
          let depth = 1;
          const exprStart = i;
          const exprLine = line;
          while (i < n && depth > 0) {
            if (src[i] === '"' || src[i] === "'") {
              const q = src[i++];
              while (i < n && src[i] !== q) { if (src[i] === "\\") i += 2; else i++; }
              i++;
            } else if (src[i] === "{") { depth++; i++; }
            else if (src[i] === "}") { depth--; if (depth > 0) i++; }
            else { if (src[i] === "\n") line++; i++; }
          }
          const inner = tokenizeJs(src.slice(exprStart, i));
          for (const t of inner) toks.push({ ...t, line: t.line + exprLine - 1 });
          i++; // consume closing }
          continue;
        }
        i++;
      }
      continue;
    }
    // Number literal
    if ((ch >= "0" && ch <= "9") || (ch === "." && src[i + 1] >= "0" && src[i + 1] <= "9")) {
      const startLine = line;
      while (i < n && /[0-9a-fA-FxXoObBn._eE]/.test(src[i])) {
        if ((src[i] === "e" || src[i] === "E") && (src[i + 1] === "+" || src[i + 1] === "-")) i += 2;
        else i++;
      }
      toks.push({ type: "lit", val: "num", line: startLine });
      continue;
    }
    // Identifier / keyword
    if (isIdStart(ch)) {
      const start = i, startLine = line;
      while (i < n && isIdPart(src[i])) i++;
      const val = src.slice(start, i);
      toks.push({ type: JS_KEYWORDS.has(val) ? "kw" : "id", val, line: startLine });
      continue;
    }
    // Multi-char punctuators
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    if (three === "===" || three === "!==" || three === "..." || three === ">>>") {
      toks.push({ type: "punct", val: three, line });
      i += 3;
      continue;
    }
    if (["==", "!=", "<=", ">=", "&&", "||", "??", "=>", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "?.", "<<", ">>"].includes(two)) {
      toks.push({ type: "punct", val: two, line });
      i += 2;
      continue;
    }
    toks.push({ type: "punct", val: ch, line });
    i++;
  }
  return toks;
}

function checkNoUndef(label, src, lineOffset = 0) {
  const toks = tokenizeJs(src);
  const declared = new Set(KNOWN_GLOBALS);
  const typeofGuardedOnLine = new Map(); // line -> Set(names)

  // Pass 1: collect all declared bindings (var/let/const/function/class/params/catch)
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === "kw" && t.val === "typeof" && toks[i + 1] && toks[i + 1].type === "id") {
      const ln = toks[i + 1].line;
      if (!typeofGuardedOnLine.has(ln)) typeofGuardedOnLine.set(ln, new Set());
      typeofGuardedOnLine.get(ln).add(toks[i + 1].val);
    }
    if (t.type === "kw" && (t.val === "function" || t.val === "class")) {
      let j = i + 1;
      if (toks[j] && toks[j].val === "*") j++;
      if (toks[j] && toks[j].type === "id") {
        declared.add(toks[j].val);
        j++;
      }
      if (t.val === "function" && toks[j] && toks[j].val === "(") {
        let depth = 1;
        j++;
        while (j < toks.length && depth > 0) {
          if (toks[j].val === "(") depth++;
          else if (toks[j].val === ")") depth--;
          else if (toks[j].type === "id" && (!toks[j - 1] || toks[j - 1].val !== ".")) {
            declared.add(toks[j].val);
          }
          j++;
        }
      }
    }
    if (t.type === "kw" && t.val === "catch" && toks[i + 1] && toks[i + 1].val === "(") {
      let j = i + 2, depth = 1;
      while (j < toks.length && depth > 0) {
        if (toks[j].val === "(") depth++;
        else if (toks[j].val === ")") depth--;
        else if (toks[j].type === "id") declared.add(toks[j].val);
        j++;
      }
    }
    // Arrow function parameters: (a, b) => or x =>
    if (t.type === "punct" && t.val === "=>") {
      const prev = toks[i - 1];
      if (prev && prev.type === "id") {
        declared.add(prev.val);
      } else if (prev && prev.val === ")") {
        let j = i - 2, depth = 1;
        while (j >= 0 && depth > 0) {
          if (toks[j].val === ")") depth++;
          else if (toks[j].val === "(") depth--;
          else if (toks[j].type === "id" && (!toks[j - 1] || toks[j - 1].val !== ".")) {
            declared.add(toks[j].val);
          }
          j--;
        }
      }
    }
    if (t.type === "kw" && (t.val === "var" || t.val === "let" || t.val === "const")) {
      let j = i + 1;
      let paren = 0, brace = 0, bracket = 0;
      let inInit = false;
      while (j < toks.length) {
        const cur = toks[j];
        if (paren === 0 && brace === 0 && bracket === 0 && (cur.val === ";" || cur.val === "in" || cur.val === "of")) break;
        if (cur.val === "(") paren++;
        else if (cur.val === ")") { if (paren === 0) break; paren--; }
        else if (cur.val === "{") brace++;
        else if (cur.val === "}") { if (brace === 0) break; brace--; }
        else if (cur.val === "[") bracket++;
        else if (cur.val === "]") { if (bracket === 0) break; bracket--; }
        else if (paren === 0 && brace === 0 && bracket === 0 && cur.val === ",") { inInit = false; }
        else if (paren === 0 && brace === 0 && bracket === 0 && cur.val === "=") { inInit = true; }
        else if (!inInit && cur.type === "id") {
          const next = toks[j + 1];
          // In object destructuring `{ a: b }`, `a` is property key and `b` is bound identifier
          if (!(brace > 0 && next && next.val === ":")) {
            declared.add(cur.val);
          }
        }
        j++;
      }
    }
  }

  // Pass 2: verify every non-property identifier reference is declared or typeof-guarded on same line
  // Also enforce function-local isolation for `keepBusy` style cross-function leaks via AST-like function-body check
  const errors = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type !== "id") continue;
    const prev = toks[i - 1];
    const next = toks[i + 1];
    // Skip property access: obj.prop or obj?.prop
    if (prev && (prev.val === "." || prev.val === "?.")) continue;
    // Skip object literal key / label: `{ foo: 1 }` or `label:` (excluding ternary `? a : b`)
    if (next && next.val === ":" && (!prev || (prev.val !== "?" && prev.val !== "case"))) continue;
    // Skip break/continue label
    if (prev && prev.type === "kw" && (prev.val === "break" || prev.val === "continue")) continue;
    // Skip typeof-guarded symbols on the same line (e.g. `if (typeof fn === "function") fn()`)
    const guarded = typeofGuardedOnLine.get(t.line);
    if (guarded && guarded.has(t.val)) continue;
    if (!declared.has(t.val)) {
      errors.push(`${label}:${t.line + lineOffset} undeclared identifier "${t.val}"`);
    }
  }
  return errors;
}

/* Verify lexical function/block scopes (catches both undeclared identifiers and cross-function leaks like keepBusy) */
function verifyLexicalScopes(label, src, lineOffset = 0) {
  const toks = tokenizeJs(src);
  const typeofGuardedOnLine = new Map();
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].type === "kw" && toks[i].val === "typeof" && toks[i + 1] && toks[i + 1].type === "id") {
      const ln = toks[i + 1].line;
      if (!typeofGuardedOnLine.has(ln)) typeofGuardedOnLine.set(ln, new Set());
      typeofGuardedOnLine.get(ln).add(toks[i + 1].val);
    }
  }

  const allScopes = [];
  function makeScope(parent, isFn, initialDecls) {
    const s = { parent, isFn, decls: new Set(initialDecls || []), refs: [] };
    allScopes.push(s);
    return s;
  }

  const rootScope = makeScope(null, true, KNOWN_GLOBALS);
  const scopeStack = [rootScope];
  const curScope = () => scopeStack[scopeStack.length - 1];
  const fnScope = () => {
    for (let k = scopeStack.length - 1; k >= 0; k--) {
      if (scopeStack[k].isFn) return scopeStack[k];
    }
    return rootScope;
  };

  let pendingFnParams = null;
  let pendingCatchParam = null;
  let pendingForDecls = null;
  const braceKindStack = [];

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const prev = toks[i - 1];
    const next = toks[i + 1];

    if (t.type === "kw" && t.val === "function") {
      let j = i + 1;
      if (toks[j] && toks[j].val === "*") j++;
      let fnName = null;
      if (toks[j] && toks[j].type === "id") {
        fnName = toks[j].val;
        const ctxPrev = (prev && prev.type === "kw" && prev.val === "async") ? toks[i - 2] : prev;
        const isExpr = ctxPrev && (
          (ctxPrev.type === "punct" && ["=", "(", "[", ",", ":", "?", "&&", "||", "??", "!", "+", "-", "=>"].includes(ctxPrev.val)) ||
          (ctxPrev.type === "kw" && ["return", "throw", "case", "new", "void", "typeof"].includes(ctxPrev.val))
        );
        if (!isExpr) fnScope().decls.add(fnName);
        j++;
      }
      const params = new Set();
      if (fnName) params.add(fnName);
      if (toks[j] && toks[j].val === "(") {
        let depth = 1; j++;
        while (j < toks.length && depth > 0) {
          if (toks[j].val === "(") depth++;
          else if (toks[j].val === ")") depth--;
          else if (toks[j].type === "id" && (!toks[j - 1] || toks[j - 1].val !== ".")) params.add(toks[j].val);
          j++;
        }
      }
      pendingFnParams = params;
      i = j - 1;
      continue;
    }

    if (t.type === "kw" && t.val === "catch") {
      const params = new Set();
      let j = i + 1;
      if (toks[j] && toks[j].val === "(") {
        let depth = 1; j++;
        while (j < toks.length && depth > 0) {
          if (toks[j].val === "(") depth++;
          else if (toks[j].val === ")") depth--;
          else if (toks[j].type === "id") params.add(toks[j].val);
          j++;
        }
      }
      pendingCatchParam = params;
      i = j - 1;
      continue;
    }

    // Track `for (let/const x ...)` bindings into the loop body (block or single statement)
    if (t.type === "kw" && t.val === "for" && next && next.val === "(") {
      let j = i + 2;
      if (toks[j] && toks[j].type === "kw" && (toks[j].val === "let" || toks[j].val === "const")) {
        const decls = new Set();
        let k = j + 1, paren = 0, brace = 0, bracket = 0, inInit = false;
        while (k < toks.length) {
          const cur = toks[k];
          if (paren === 0 && brace === 0 && bracket === 0 && (cur.val === ";" || cur.val === "in" || cur.val === "of" || cur.val === ")")) break;
          if (cur.val === "(") paren++;
          else if (cur.val === ")") paren--;
          else if (cur.val === "{") brace++;
          else if (cur.val === "}") brace--;
          else if (cur.val === "[") bracket++;
          else if (cur.val === "]") bracket--;
          else if (paren === 0 && brace === 0 && bracket === 0 && cur.val === ",") inInit = false;
          else if (paren === 0 && brace === 0 && bracket === 0 && cur.val === "=") inInit = true;
          else if (!inInit && cur.type === "id" && !(brace > 0 && toks[k + 1] && toks[k + 1].val === ":")) decls.add(cur.val);
          k++;
        }
        // Attach to current scope as well so single-line `for (let i = 0; i < n; i++) body;` resolves cleanly
        for (const d of decls) curScope().decls.add(d);
        pendingForDecls = decls;
      }
      continue;
    }

    if (t.type === "punct" && t.val === "=>" && next && next.val === "{") {
      const params = new Set();
      if (prev && prev.type === "id") params.add(prev.val);
      else if (prev && prev.val === ")") {
        let j = i - 2, depth = 1;
        while (j >= 0 && depth > 0) {
          if (toks[j].val === ")") depth++;
          else if (toks[j].val === "(") depth--;
          else if (toks[j].type === "id" && (!toks[j - 1] || toks[j - 1].val !== ".")) params.add(toks[j].val);
          j--;
        }
      }
      pendingFnParams = params;
      continue;
    }

    if (t.type === "punct" && t.val === "{") {
      if (pendingFnParams) {
        scopeStack.push(makeScope(curScope(), true, pendingFnParams));
        pendingFnParams = null;
        braceKindStack.push("fn");
      } else if (pendingCatchParam) {
        scopeStack.push(makeScope(curScope(), false, pendingCatchParam));
        pendingCatchParam = null;
        braceKindStack.push("block");
      } else {
        const isObj = prev && (
          (prev.type === "punct" && ["=", "(", "[", ",", ":", "?", "&&", "||", "??", "!", "+", "-", "=>"].includes(prev.val)) ||
          (prev.type === "kw" && ["return", "throw", "case"].includes(prev.val))
        );
        if (isObj) {
          braceKindStack.push("obj");
        } else {
          scopeStack.push(makeScope(curScope(), false, pendingForDecls));
          pendingForDecls = null;
          braceKindStack.push("block");
        }
      }
      continue;
    }

    if (t.type === "punct" && t.val === "}") {
      const kind = braceKindStack.pop();
      if ((kind === "fn" || kind === "block") && scopeStack.length > 1) scopeStack.pop();
      continue;
    }

    if (t.type === "kw" && (t.val === "var" || t.val === "let" || t.val === "const")) {
      const target = t.val === "var" ? fnScope() : curScope();
      let j = i + 1;
      let paren = 0, brace = 0, bracket = 0, inInit = false;
      while (j < toks.length) {
        const cur = toks[j];
        if (paren === 0 && brace === 0 && bracket === 0 && (cur.val === ";" || cur.val === "in" || cur.val === "of")) break;
        if (cur.val === "(") paren++;
        else if (cur.val === ")") { if (paren === 0) break; paren--; }
        else if (cur.val === "{") brace++;
        else if (cur.val === "}") { if (brace === 0) break; brace--; }
        else if (cur.val === "[") bracket++;
        else if (cur.val === "]") { if (bracket === 0) break; bracket--; }
        else if (paren === 0 && brace === 0 && bracket === 0 && cur.val === ",") inInit = false;
        else if (paren === 0 && brace === 0 && bracket === 0 && cur.val === "=") inInit = true;
        else if (!inInit && cur.type === "id" && !(brace > 0 && toks[j + 1] && toks[j + 1].val === ":")) {
          target.decls.add(cur.val);
        }
        j++;
      }
      continue;
    }

    // Single-expression arrow `x => expr` or `(a, b) => expr` (without `{}`)
    if (t.type === "punct" && t.val === "=>" && next && next.val !== "{") {
      if (prev && prev.type === "id") curScope().decls.add(prev.val);
      else if (prev && prev.val === ")") {
        let j = i - 2, depth = 1;
        while (j >= 0 && depth > 0) {
          if (toks[j].val === ")") depth++;
          else if (toks[j].val === "(") depth--;
          else if (toks[j].type === "id" && (!toks[j - 1] || toks[j - 1].val !== ".")) curScope().decls.add(toks[j].val);
          j--;
        }
      }
      continue;
    }

    if (t.type !== "id") continue;
    if (prev && (prev.val === "." || prev.val === "?.")) continue;
    if (next && next.val === ":" && (!prev || (prev.val !== "?" && prev.val !== "case"))) continue;
    if (prev && prev.type === "kw" && (prev.val === "break" || prev.val === "continue")) continue;
    if (next && next.val === "=>") continue;
    if (prev && (prev.val === "(" || prev.val === ",")) {
      let scan = i + 1;
      while (scan < toks.length && (toks[scan].type === "id" || toks[scan].val === ",")) scan++;
      if (toks[scan] && toks[scan].val === ")" && toks[scan + 1] && toks[scan + 1].val === "=>") continue;
    }
    const guarded = typeofGuardedOnLine.get(t.line);
    if (guarded && guarded.has(t.val)) continue;
    curScope().refs.push({ name: t.val, line: t.line + lineOffset });
  }

  const errors = [];
  for (const sc of allScopes) {
    for (const r of sc.refs) {
      let s = sc, found = false;
      while (s) {
        if (s.decls.has(r.name)) { found = true; break; }
        s = s.parent;
      }
      if (!found) errors.push(`${label}:${r.line} undeclared or out-of-scope identifier "${r.name}"`);
    }
  }
  return errors;
}

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("PASS:", name);
}

// 1. Recursive JavaScript / MJS syntax validation
check("1. Recursive JS/MJS syntax validation", () => {
  const jsFiles = walkFiles(ROOT).filter((f) => /\.(m?js)$/.test(f));
  assert(jsFiles.length >= 20, `Expected >=20 JS/MJS files recursively, found ${jsFiles.length}`);
  for (const f of jsFiles) {
    execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
  }
});

// 2. Inline <script> syntax validation
check("2. Inline script syntax validation", () => {
  const html = read("index.html");
  const rx = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m, count = 0;
  while ((m = rx.exec(html)) !== null) {
    count++;
    const tmp = path.join(os.tmpdir(), `mr-inline-${count}-${process.pid}.js`);
    fs.writeFileSync(tmp, m[1], "utf8");
    try {
      execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe" });
    } finally {
      fs.unlinkSync(tmp);
    }
  }
  assert.strictEqual(count, 0, "Expected zero inline scripts in index.html (strict CSP)");
});

// 3. Lexical scope / undeclared-identifier (no-undef) check across first-party JS and inline scripts
check("3. Lexical scope & no-undef validation", () => {
  // Self-test that verifier catches both undeclared calls and cross-function leaks (MR-AUD-001 / MR-AUD-002)
  const selfErrs = verifyLexicalScopes("selftest", 'function a(){ var keepBusy = true; return keepBusy; } function b(){ if (!keepBusy) clearRemoteVocalPreview(); }');
  assert(selfErrs.some((e) => e.includes('"keepBusy"')), "no-undef verifier failed to detect cross-function keepBusy leak");
  assert(selfErrs.some((e) => e.includes('"clearRemoteVocalPreview"')), "no-undef verifier failed to detect undeclared clearRemoteVocalPreview");

  const errors = [];
  const firstPartyJs = walkFiles(ROOT).filter((f) => {
    const rel = path.relative(ROOT, f).replace(/\\/g, "/");
    return rel.endsWith(".js") && !rel.startsWith("lib/") && !rel.startsWith("ort/");
  });
  for (const f of firstPartyJs) {
    const rel = path.relative(ROOT, f).replace(/\\/g, "/");
    const src = fs.readFileSync(f, "utf8");
    errors.push(...checkNoUndef(rel, src, 0), ...verifyLexicalScopes(rel, src, 0));
  }
  const html = read("index.html");
  const rx = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = rx.exec(html)) !== null) {
    const startLine = html.slice(0, m.index).split("\n").length - 1;
    errors.push(...checkNoUndef("index.html", m[1], startLine), ...verifyLexicalScopes("index.html", m[1], startLine));
  }
  const uniqueErrors = [...new Set(errors)];
  assert.strictEqual(uniqueErrors.length, 0, "Undeclared/out-of-scope identifiers found:\n  " + uniqueErrors.join("\n  "));
});

// 4. DSP self-test
check("4. DSP self-test", () => {
  const Dsp = require(path.join(ROOT, "dsp.js"));
  const res = Dsp.selfTest();
  assert(typeof res === "string" && res.includes("mdx-identitas"), "Unexpected Dsp.selfTest output: " + res);
});

// 5. Spleeter identity reconstruction & split-path equivalence
check("5. Spleeter identity reconstruction", () => {
  const SpStages = require(path.join(ROOT, "spleeter-stages.js"));
  const n = 44100;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 44100);
    R[i] = 0.35 * Math.cos((2 * Math.PI * 330 * i) / 44100);
  }
  const an1 = SpStages.analyze(L, R);
  const v = new Float32Array(an1.mag.length).fill(1.0);
  const g = new Float32Array(an1.mag.length).fill(0.0);
  const out1 = SpStages.synthesize(an1.left, an1.right, an1.frames, an1.splits, v, g, n);

  const an2 = SpStages.analyze(L, R);
  SpStages.applyMask(an2.left, an2.right, an2.frames, an2.splits, v, g);
  const out2 = SpStages.istftTrim(an2.left, an2.right, an2.frames, n);

  let maxDiff = 0, maxErr = 0;
  for (let i = 4096; i < n - 4096; i++) {
    maxDiff = Math.max(maxDiff, Math.abs(out1.l[i] - out2.l[i]), Math.abs(out1.r[i] - out2.r[i]));
    maxErr = Math.max(maxErr, Math.abs(out2.l[i] - L[i]), Math.abs(out2.r[i] - R[i]));
  }
  assert.strictEqual(maxDiff, 0, "Split Spleeter path diverged from synthesize");
  assert(maxErr < 1e-6, "Spleeter interior identity error too large: " + maxErr);
});

// 6. Asset-version consistency
check("6. Asset-version consistency", () => {
  const html = read("index.html");
  const m = read("coi-bootstrap.js").match(/var\s+ASSET_V\s*=\s*"([^"]+)"/);
  assert(m, "ASSET_V not found in coi-bootstrap.js");
  const v = m[1];
  const qMatches = html.match(/\?v=(\d+)/g) || [];
  assert(qMatches.length > 0, "No ?v= query strings found in index.html");
  for (const q of qMatches) {
    assert.strictEqual(q, `?v=${v}`, `Mismatched asset query ${q} (expected ?v=${v})`);
  }
  for (const wf of ["worker.js", "dsp-worker.js"]) {
    const src = read(wf);
    assert(src.includes(`"?v=${v}"`), `${wf} missing fallback "?v=${v}"`);
  }
  const verTxt = read("VERSION.txt").trim();
  assert(verTxt.includes("1.1.0"), `Unexpected VERSION.txt: ${verTxt}`);
});

// 7. Service-worker precache consistency
check("7. Service-worker precache consistency", () => {
  const sw = read("coi-serviceworker.js");
  const arrays = [...sw.matchAll(/var\s+PRECACHE_(?:STATIC|SCRIPTS)\s*=\s*\[([\s\S]*?)\];/g)];
  assert.strictEqual(arrays.length, 2, "Expected PRECACHE_STATIC and PRECACHE_SCRIPTS");
  for (const arr of arrays) {
    const items = [...arr[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    for (const item of items) {
      if (item === "./") continue;
      assert(fs.existsSync(path.join(ROOT, item)), `Precached file missing: ${item}`);
    }
  }
  assert(!sw.includes("fraunces-latin-wght-italic.woff2"), "Unused italic font still in SW precache");
});

// 8. Bundled & split model byte-length and SHA-256 verification
check("8. Bundled & split model byte-length and SHA-256 verification", () => {
  const { MODELS, isModelBundled } = require(path.join(ROOT, "models-config.js"));
  assert.strictEqual(MODELS.length, 7, "Expected 7 models in MRModels.MODELS");
  let bundledCount = 0, splitCount = 0;
  for (const model of MODELS) {
    for (const part of model.parts) {
      if (!isModelBundled(model)) {
        assert(!part.url.includes("/resolve/main/"), `Mutable HF URL found: ${part.url}`);
        assert(/\/resolve\/[0-9a-f]{40}\//.test(part.url), `External URL not pinned to 40-char SHA: ${part.url}`);
        continue;
      }
      bundledCount++;
      if (Array.isArray(part.urls) && part.urls.length > 0) {
        splitCount++;
        const bufs = part.urls.map((u) => fs.readFileSync(path.join(ROOT, u)));
        const total = bufs.reduce((s, b) => s + b.length, 0);
        assert.strictEqual(total, part.bytes, `Split byte mismatch for ${part.label}`);
        assert.strictEqual(sha256Buffers(bufs), part.sha256, `Split SHA-256 mismatch for ${part.label}`);
      } else {
        const buf = fs.readFileSync(path.join(ROOT, part.url));
        assert.strictEqual(buf.length, part.bytes, `Byte mismatch for ${part.label}`);
        assert.strictEqual(sha256Buffers([buf]), part.sha256, `SHA-256 mismatch for ${part.label}`);
      }
    }
  }
  assert.strictEqual(bundledCount, 3, "Expected 3 bundled models");
  assert.strictEqual(splitCount, 1, "Expected 1 split bundled model (kim16)");
});

// 9. Local asset, Markdown link & CI workflow validation
check("9. Local asset, Markdown link & CI workflow validation", () => {
  const html = read("index.html");
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const raw = m[1];
    if (/^(?:https?:|data:|mailto:|#)/i.test(raw)) continue;
    const clean = raw.split("?")[0].split("#")[0];
    if (!clean) continue;
    assert(fs.existsSync(path.join(ROOT, clean)), `Missing local asset referenced in index.html: ${clean}`);
  }
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.strictEqual(manifest.theme_color, "#e7eff9", "manifest theme_color mismatch");
  assert.strictEqual(manifest.background_color, "#e7eff9", "manifest background_color mismatch");
  for (const icon of manifest.icons || []) {
    assert(fs.existsSync(path.join(ROOT, icon.src)), `Missing manifest icon: ${icon.src}`);
  }
  const readme = read("README.md");
  for (const m of readme.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const target = m[1].trim();
    if (/^(?:https?:|mailto:|#)/i.test(target)) continue;
    const clean = target.split("?")[0].split("#")[0];
    assert(fs.existsSync(path.join(ROOT, clean)), `Broken local Markdown link in README.md: ${clean}`);
  }
  assert(fs.existsSync(path.join(ROOT, "THIRD_PARTY_NOTICES.md")), "Missing THIRD_PARTY_NOTICES.md");
  assert(fs.existsSync(path.join(ROOT, ".github/workflows/ci.yml")), "Missing .github/workflows/ci.yml");
  assert(fs.existsSync(path.join(ROOT, ".nojekyll")), "Missing .nojekyll");
});

// 10. Worker import path validation
check("10. Worker import path validation", () => {
  for (const wf of ["worker.js", "dsp-worker.js", "encoder.js"]) {
    const src = read(wf);
    for (const m of src.matchAll(/importScripts\("([^"]+)"/g)) {
      const target = m[1].split("?")[0];
      assert(fs.existsSync(path.join(ROOT, target)), `Missing importScripts target ${target} in ${wf}`);
    }
  }
  assert(fs.existsSync(path.join(ROOT, "lib/lame.min.js")), "Missing local lib/lame.min.js");
  assert(fs.existsSync(path.join(ROOT, "ort/ort.wasm.min.js")), "Missing local ort/ort.wasm.min.js");
  assert(fs.existsSync(path.join(ROOT, "ort/ort.webgpu.min.js")), "Missing local ort/ort.webgpu.min.js");
});

// 11. Full-repository cache/storage isolation, branding, CDN & innerHTML scan
check("11. Cache/storage isolation, branding, CDN & innerHTML scan", () => {
  const firstPartyFiles = walkFiles(ROOT).filter((f) => {
    const rel = path.relative(ROOT, f).replace(/\\/g, "/");
    if (rel === "scripts/ci-check.js") return false;
    if (rel.startsWith("lib/") || rel.startsWith("ort/")) return false;
    return /\.(html|js)$/.test(rel);
  });
  const forbidden = [
    "pemutar-fase",
    "vp-video-translator",
    "videoplayer-v8-process-settings",
    "videoplayer-v7-history",
    "pemutar-v3-vocal-ekspor",
    "VideoPlayer 13.2.1",
    "VideoPlayer-Batch-",
    "videoplayer-riwayat-",
    '"kim32"',
    "cdn.jsdelivr.net",
    "/resolve/main/",
    "?v=1321",
    "?v=100"
  ];
  for (const f of firstPartyFiles) {
    const rel = path.relative(ROOT, f).replace(/\\/g, "/");
    const src = fs.readFileSync(f, "utf8");
    for (const token of forbidden) {
      assert(!src.includes(token), `Forbidden token "${token}" found in ${rel}`);
    }
    assert(!src.includes("innerHTML"), `innerHTML found in ${rel}`);
  }
  assert(read("app.js").includes('var HISTORY_KEY = "musicremover-v1-history"'), "app.js HISTORY_KEY not set to musicremover-v1-history");
  assert(read("studio-ui.js").includes('"musicremover-v1-history"'), "studio-ui.js history key mismatch");
  const studioCss = read("styles/studio.css");
  assert(!/\[data-mode="vstop"\],\s*(?:\/\*[\s\S]*?\*\/\s*)?dialog\.guide/.test(studioCss), "Broken trailing comma merging .ab-main stop rule into dialog.guide");
});


// 12. Model FP16 tensor dtypes, provenance documentation & unresolved-license guards
check("12. Model FP16 tensor dtypes, provenance & licensing guards", () => {
  const mrModels = require(path.join(ROOT, "models-config.js"));
  const provDoc = read("docs/MODEL_PROVENANCE.md");
  const convDoc = read("docs/MODEL_CONVERSION.md");
  const notices = read("THIRD_PARTY_NOTICES.md");
  assert(fs.existsSync(path.join(ROOT, "scripts/convert-model-fp32-to-fp16.py")), "Missing scripts/convert-model-fp32-to-fp16.py");
  assert(fs.existsSync(path.join(ROOT, "scripts/verify-model-conversion.py")), "Missing scripts/verify-model-conversion.py");
  assert(convDoc.includes("convert-model-fp32-to-fp16.py"), "docs/MODEL_CONVERSION.md missing conversion utility reference");

  // Minimal ONNX protobuf initializer dtype scanner (1=FLOAT32, 10=FLOAT16)
  function scanOnnxInitDtypes(buf) {
    let pos = 0;
    const len = buf.length;
    const counts = { fp16: 0, fp32: 0, other: 0 };
    function readVarint(b, p) {
      let res = 0, shift = 0;
      while (p < b.length) {
        const byte = b[p++];
        res += (byte & 0x7f) * Math.pow(2, shift);
        if ((byte & 0x80) === 0) return [res, p];
        shift += 7;
      }
      return [res, p];
    }
    while (pos < len) {
      const [tag, p1] = readVarint(buf, pos); pos = p1;
      const fn = Math.floor(tag / 8), wire = tag & 7;
      if (wire === 0) { const [, p2] = readVarint(buf, pos); pos = p2; }
      else if (wire === 1) { pos += 8; }
      else if (wire === 5) { pos += 4; }
      else if (wire === 2) {
        const [ln, p2] = readVarint(buf, pos); pos = p2;
        const end = pos + ln;
        if (fn === 7) { // GraphProto
          let gp = pos;
          while (gp < end) {
            const [gtag, gp1] = readVarint(buf, gp); gp = gp1;
            const gfn = Math.floor(gtag / 8), gwire = gtag & 7;
            if (gwire === 0) { const [, gp2] = readVarint(buf, gp); gp = gp2; }
            else if (gwire === 1) { gp += 8; }
            else if (gwire === 5) { gp += 4; }
            else if (gwire === 2) {
              const [gln, gp2] = readVarint(buf, gp); gp = gp2;
              const gend = gp + gln;
              if (gfn === 5) { // initializer TensorProto
                let tp = gp, dtype = 0;
                while (tp < gend) {
                  const [ttag, tp1] = readVarint(buf, tp); tp = tp1;
                  const tfn = Math.floor(ttag / 8), twire = ttag & 7;
                  if (twire === 0) {
                    const [tval, tp2] = readVarint(buf, tp); tp = tp2;
                    if (tfn === 2) dtype = tval;
                  } else if (twire === 1) { tp += 8; }
                  else if (twire === 5) { tp += 4; }
                  else if (twire === 2) {
                    const [tln, tp2] = readVarint(buf, tp); tp = tp2 + tln;
                  } else break;
                }
                if (dtype === 10) counts.fp16++;
                else if (dtype === 1) counts.fp32++;
                else counts.other++;
              }
              gp = gend;
            } else break;
          }
        }
        pos = end;
      } else break;
    }
    return counts;
  }

  for (const m of mrModels.MODELS) {
    for (const part of m.parts) {
      assert(provDoc.includes(part.sha256), `SHA-256 for ${m.id} (${part.label}) missing in docs/MODEL_PROVENANCE.md`);
      assert(notices.includes(part.sha256), `SHA-256 for ${m.id} (${part.label}) missing in THIRD_PARTY_NOTICES.md`);
      if (mrModels.isModelBundled(m)) {
        const files = Array.isArray(part.urls) && part.urls.length ? part.urls : [part.url];
        const buf = Buffer.concat(files.map((rel) => fs.readFileSync(path.join(ROOT, rel))));
        const dtypes = scanOnnxInitDtypes(buf);
        assert(dtypes.fp16 > 0, `Bundled FP16 model ${m.id} has zero FLOAT16 initializers`);
        assert.strictEqual(dtypes.fp32, 0, `Bundled FP16 model ${m.id} unexpectedly has ${dtypes.fp32} FLOAT32 initializers`);
      }
    }
  }

  // Ensure unresolved bundled UVR models are never silently labeled VERIFIED or unconditionally redistributable
  assert(notices.includes("locally generated reduced-precision derivative"), "THIRD_PARTY_NOTICES.md missing required FP16 derivative wording");
  for (const blockedId of ["u9482_16", "u9703_16", "kim16"]) {
    const rowRe = new RegExp(`\\|\\s*\`${blockedId}\`\\s*\\|[^\\n]*\\|\\s*\\*\\*VERIFIED\\*\\*\\s*\\|`);
    assert(!rowRe.test(provDoc), `Unresolved model ${blockedId} must not be classified as VERIFIED in docs/MODEL_PROVENANCE.md`);
  }
});


// 13. Security (CSP), LICENSE, third-party texts, accessibility & OSS governance
check("13. CSP, LICENSE, licenses/, aria-modal & OSS governance", () => {
  const html = read("index.html");
  assert(html.includes('http-equiv="Content-Security-Policy"'), "Missing CSP meta tag in index.html");
  assert(html.includes("script-src 'self'"), "CSP must restrict script-src to 'self'");
  assert(!/script-src[^;]*'unsafe-inline'/.test(html), "CSP script-src must not allow 'unsafe-inline'");
  assert(!/style-src[^;]*'unsafe-inline'/.test(html), "CSP style-src must not allow 'unsafe-inline'");
  assert(!/\bstyle\s*=/.test(html), "index.html must not contain inline style= attributes under strict CSP");
  assert(html.includes('class="skip-link"'), "Missing skip-link in index.html");
  assert.strictEqual((html.match(/aria-modal="true"/g) || []).length, 3, "Expected aria-modal=true on all 3 dialogs");
  assert(fs.existsSync(path.join(ROOT, "coi-bootstrap.js")), "Missing coi-bootstrap.js");
  assert(fs.existsSync(path.join(ROOT, "app.js")), "Missing app.js");
  const requiredFiles = [
    "LICENSE",
    "licenses/MIT-onnxruntime.txt",
    "licenses/LGPL-3.0.txt",
    "licenses/GPL-3.0.txt",
    "licenses/OFL-1.1-Outfit.txt",
    "licenses/OFL-1.1-Fraunces.txt",
    "licenses/OFL-1.1-JetBrainsMono.txt",
    "README.id.md",
    "CHANGELOG.md",
    "CONTRIBUTING.md",
    "CODE_OF_CONDUCT.md",
    "SECURITY.md",
    "SUPPORT.md",
    "DECISIONS.md",
    "docs/COMPATIBILITY_MATRIX.md",
    "docs/SBOM.json",
    "docs/RELEASE_NOTES_v1.1.0.md",
    ".github/ISSUE_TEMPLATE/bug_report.yml",
    ".github/ISSUE_TEMPLATE/feature_request.yml",
    ".github/ISSUE_TEMPLATE/config.yml",
    "tests/unit.test.js",
  ];
  for (const rel of requiredFiles) {
    assert(fs.existsSync(path.join(ROOT, rel)), `Missing required OSS file: ${rel}`);
  }
  const sbom = JSON.parse(read("docs/SBOM.json"));
  assert.strictEqual(sbom.bomFormat, "CycloneDX");
});

console.log(`\nALL ${passed} CI CHECKS PASSED`);

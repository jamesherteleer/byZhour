// Minimal GitHub Contents API client for the private data repository.

const enc = (s) => {
  const b = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
};
const dec = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.status = status; }
  get conflict() { return this.status === 409 || this.status === 422; }
  get auth() { return this.status === 401 || this.status === 403; }
}

export class GitHub {
  constructor({ owner, repo, branch = 'main', token, apiBase = 'https://api.github.com' }) {
    Object.assign(this, { owner, repo, branch, token, apiBase: apiBase.replace(/\/$/, '') });
  }

  async req(method, path, body) {
    const url = `${this.apiBase}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${path}`;
    let res;
    try {
      res = await fetch(url, {
        method,
        cache: 'no-store', // the API sends max-age=60; a cached read would hide another device's edits
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GitHubError('Réseau indisponible', 0);
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      let msg = `GitHub ${res.status}`;
      try { const j = await res.json(); if (j.message) msg += ` : ${j.message}`; } catch {}
      throw new GitHubError(msg, res.status);
    }
    return res.json();
  }

  ref() { return `?ref=${encodeURIComponent(this.branch)}`; }

  async repoInfo() {
    return this.req('GET', '');
  }

  /** Directory listing: [{name, path, sha, type}] — [] when the folder does not exist. */
  async list(dir) {
    const r = await this.req('GET', `/contents/${dir}${this.ref()}`);
    return Array.isArray(r) ? r : [];
  }

  /** {data, sha} or null */
  async get(path) {
    const r = await this.req('GET', `/contents/${path}${this.ref()}`);
    if (!r) return null;
    let text;
    if (r.content) text = dec(r.content);
    else if (r.git_url) { // files > 1 MB come without inline content
      const blob = await this.req('GET', `/git/blobs/${r.sha}`);
      text = dec(blob.content);
    } else text = '{}';
    return { data: JSON.parse(text), sha: r.sha };
  }

  /** Writes a JSON file; returns the new blob sha. Throws GitHubError (conflict on 409/422). */
  async put(path, data, sha, message) {
    const body = { message, content: enc(JSON.stringify(data, null, 1) + '\n'), branch: this.branch };
    if (sha) body.sha = sha;
    const r = await this.req('PUT', `/contents/${path}`, body);
    if (!r) throw new GitHubError('Dépôt ou branche introuvable', 404);
    return r.content.sha;
  }
}

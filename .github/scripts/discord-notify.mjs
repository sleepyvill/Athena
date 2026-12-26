#!/usr/bin/env node
// language: JavaScript (Node 20+ ESM), file: .github/scripts/discord-notify.mjs
// Turns the GitHub event payload (GITHUB_EVENT_PATH) into one Discord embed and POSTs it to DISCORD_WEBHOOK_URL.
// Exits 0 without sending when the webhook secret is absent (fork PRs). --dry-run prints the body instead.

import { readFile } from "node:fs/promises";

const WEBHOOK = process.env.DISCORD_WEBHOOK_URL ?? "";
const DRY_RUN = process.argv.includes("--dry-run");
const SERVER = process.env.GITHUB_SERVER_URL ?? "https://github.com";
const REPO = process.env.GITHUB_REPOSITORY ?? "sleepyvill/Athena";

const COLORS = {
  blurple: 0x5865f2,
  green: 0x57f287,
  yellow: 0xfee75c,
  red: 0xed4245,
  purple: 0x9b59b6,
  pink: 0xeb459e,
};

function truncate(text, max) {
  const flat = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

function escape_md(text) {
  return String(text ?? "").replace(/([\\*_~`|>\[\]])/g, "\\$1");
}

function short_sha(sha) {
  return String(sha ?? "").slice(0, 7);
}

function user_embed(user, url) {
  if (!user?.login) return undefined;
  return {
    name: user.login,
    url: url ?? `${SERVER}/${user.login}`,
    icon_url: user.avatar_url,
  };
}

function repo_footer(event, extra) {
  return {
    text: truncate(`${REPO} · ${event}${extra ? ` · ${extra}` : ""}`, 2048),
  };
}

function body_excerpt(body, max = 320) {
  const clean = String(body ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .trim();
  return truncate(clean, max);
}

function base_embed({ event, color, author, title, url, description, fields }) {
  const embed = {
    color,
    title: truncate(title, 256),
    url,
    description: description ? truncate(description, 4000) : undefined,
    fields: fields?.filter((f) => f && f.value),
    author,
    footer: repo_footer(event),
    timestamp: new Date().toISOString(),
  };
  if (!embed.description) delete embed.description;
  if (!embed.fields?.length) delete embed.fields;
  if (!embed.author) delete embed.author;
  return embed;
}

function format_push(payload) {
  const branch = String(payload.ref ?? "").replace(/^refs\/heads\//, "");
  const commits = Array.isArray(payload.commits) ? payload.commits : [];
  const count = payload.size ?? commits.length;
  const compare = payload.compare ?? "";
  const head = payload.head_commit;

  if (count === 0) {
    return base_embed({
      event: "push",
      color: COLORS.yellow,
      author: user_embed(payload.sender),
      title: `branch ${branch} updated`,
      url: `${SERVER}/${REPO}/tree/${encodeURIComponent(branch)}`,
      description: payload.deleted
        ? `Branch \`${escape_md(branch)}\` was deleted.`
        : `\`${escape_md(branch)}\` now points at \`${short_sha(payload.after)}\`.`,
    });
  }

  const shown = commits.slice(0, 8);
  const lines = shown.map((c) => {
    const msg = escape_md(truncate(c.message?.split("\n")[0] ?? "", 90));
    const who = escape_md(c.author?.name ?? c.author?.username ?? "unknown");
    return `[\`${short_sha(c.id)}\`](${c.url}) ${msg} — ${who}`;
  });
  if (count > shown.length) lines.push(`…and ${count - shown.length} more commit(s)`);

  const single = commits.length === 1 && head;
  const title = single
    ? `push · ${truncate(head.message?.split("\n")[0] ?? "", 120)} → ${branch}`
    : `push · ${count} commit${count === 1 ? "" : "s"} → ${branch}`;

  return base_embed({
    event: "push",
    color: COLORS.blurple,
    author: user_embed(payload.sender),
    title,
    url: compare || (head?.url ?? `${SERVER}/${REPO}/commits/${branch}`),
    description: lines.join("\n"),
    fields: [
      { name: "Branch", value: `\`${escape_md(branch)}\``, inline: true },
      { name: "Commits", value: String(count), inline: true },
      { name: "Head", value: `[\`${short_sha(payload.after)}\`](${SERVER}/${REPO}/commit/${payload.after})`, inline: true },
    ],
  });
}

function format_release(payload) {
  const r = payload.release;
  const tag = r.tag_name ?? "";
  const name = r.name || tag;
  const notes = body_excerpt(r.body, 380);
  return base_embed({
    event: "release",
    color: r.prerelease ? COLORS.yellow : COLORS.green,
    author: user_embed(r.author ?? payload.sender),
    title: `release · ${truncate(name, 150)}`,
    url: r.html_url,
    description: notes || "No release notes.",
    fields: [
      { name: "Tag", value: `\`${escape_md(tag)}\``, inline: true },
      { name: "Type", value: r.prerelease ? "Pre-release" : "Stable", inline: true },
      { name: "Draft", value: r.draft ? "Yes" : "No", inline: true },
    ],
  });
}

function format_issue(payload) {
  const i = payload.issue;
  const action = payload.action; // opened | closed | reopened
  const reason = payload.issue?.state_reason;
  const color =
    action === "opened" ? COLORS.yellow : action === "reopened" ? COLORS.pink : reason === "not_planned" ? COLORS.red : COLORS.green;
  const labels = (i.labels ?? []).map((l) => `\`${escape_md(l.name)}\``).join("  ");
  return base_embed({
    event: `issue ${action}`,
    color,
    author: user_embed(i.user),
    title: `issue #${i.number} ${action} · ${truncate(i.title, 150)}`,
    url: i.html_url,
    description: body_excerpt(i.body, 320) || "_No description._",
    fields: [
      labels ? { name: "Labels", value: truncate(labels, 1000) } : undefined,
      reason ? { name: "Reason", value: escape_md(String(reason).replace(/_/g, " ")), inline: true } : undefined,
      { name: "Comments", value: String(i.comments ?? 0), inline: true },
    ],
  });
}

function format_pull_request(payload) {
  const pr = payload.pull_request;
  const action = payload.action; // opened | closed | reopened
  const merged = Boolean(pr.merged);
  const color = action === "opened" ? COLORS.blurple : action === "reopened" ? COLORS.pink : merged ? COLORS.purple : COLORS.red;
  const verb = action === "closed" ? (merged ? "merged" : "closed") : action;
  return base_embed({
    event: `pull request ${verb}`,
    color,
    author: user_embed(pr.user),
    title: `PR #${pr.number} ${verb} · ${truncate(pr.title, 150)}`,
    url: pr.html_url,
    description: body_excerpt(pr.body, 320) || "_No description._",
    fields: [
      { name: "Head", value: `\`${escape_md(pr.head?.ref ?? "?")}\``, inline: true },
      { name: "Base", value: `\`${escape_md(pr.base?.ref ?? "?")}\``, inline: true },
      merged
        ? { name: "Merged by", value: escape_md(payload.pull_request.merged_by?.login ?? payload.sender?.login ?? "?"), inline: true }
        : undefined,
      { name: "Changes", value: `+${pr.additions ?? 0} / -${pr.deletions ?? 0} in ${pr.changed_files ?? 0} file(s)`, inline: true },
    ],
  });
}

function format_dispatch(payload) {
  const who = payload.sender?.login ?? process.env.GITHUB_ACTOR ?? "someone";
  return base_embed({
    event: "test",
    color: COLORS.blurple,
    author: user_embed(payload.sender),
    title: "webhook wired up — test update",
    url: `${SERVER}/${REPO}`,
    description: `GitHub Actions → Discord is live for **${REPO}**.`,
    fields: [{ name: "Triggered by", value: escape_md(who), inline: true }],
  });
}

function build_embed(payload) {
  const event = process.env.GITHUB_EVENT_NAME ?? "";
  switch (event) {
    case "push":
      return format_push(payload);
    case "release":
      return format_release(payload);
    case "issues":
      return format_issue(payload);
    case "pull_request":
      return format_pull_request(payload);
    case "workflow_dispatch":
      return format_dispatch(payload);
    default:
      return base_embed({
        event: event || "event",
        color: COLORS.blurple,
        author: user_embed(payload.sender),
        title: `${event} in ${REPO}`,
        url: `${SERVER}/${REPO}`,
      });
  }
}

async function send(body) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(WEBHOOK, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok || res.status === 204) return { ok: true, status: res.status };
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      const wait_ms = Math.min(Number(data.retry_after ?? 1) * 1000, 10_000);
      console.error(`discord rate-limited, waiting ${Math.round(wait_ms)}ms (attempt ${attempt})`);
      await new Promise((r) => setTimeout(r, wait_ms));
      continue;
    }
    const text = await res.text().catch(() => "");
    throw new Error(`discord webhook rejected the message: HTTP ${res.status} ${truncate(text, 300)}`);
  }
  throw new Error("discord webhook still rate-limited after 3 attempts");
}

async function main() {
  const event_path = process.env.GITHUB_EVENT_PATH;
  let payload = {};
  if (event_path) {
    try {
      payload = JSON.parse(await readFile(event_path, "utf8"));
    } catch (err) {
      console.error(`could not read event payload at ${event_path}: ${err.message}`);
    }
  }

  const embed = build_embed(payload);
  const body = {
    username: "Athena · GitHub",
    avatar_url: `${SERVER}/${REPO.split("/")[0]}.png`,
    allowed_mentions: { parse: [] },
    embeds: [embed],
  };

  if (DRY_RUN) {
    console.log(JSON.stringify(body, null, 2));
    return;
  }
  if (!WEBHOOK) {
    console.log("DISCORD_WEBHOOK_URL is not set (expected for fork pull requests) — skipping send.");
    return;
  }
  const result = await send(body);
  console.log(`discord update sent (${process.env.GITHUB_EVENT_NAME}): HTTP ${result.status}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

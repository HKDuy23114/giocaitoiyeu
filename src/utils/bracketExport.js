import { computePlayoffs8Layout } from "./swissEngine";

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

export function exportBracketAsPng(bracket, roundLabelResolver, theme = "dark") {
  const activeMatches = bracket.playoffs || {};
  const layout = computePlayoffs8Layout(activeMatches, bracket.includeThirdPlace);
  const headerH = 88;
  const scale = 2;
  const totalW = layout.width;
  const totalH = layout.height + headerH;

  const canvas = document.createElement("canvas");
  canvas.width = totalW * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.scale(scale, scale);

  const isLight = theme === "light";
  const palette = {
    bg: isLight ? "#eef2f7" : "#090b10",
    surface: isLight ? "#ffffff" : "#0e111a",
    elevated: isLight ? "#e2e8f0" : "#151a27",
    border: isLight ? "rgba(15, 23, 42, 0.22)" : "rgba(148, 163, 184, 0.25)",
    text: isLight ? "#0f172a" : "#f8fafc",
    muted: isLight ? "#475569" : "#94a3b8",
    gold: isLight ? "#b45309" : "#d8b25c",
    goldBg: isLight ? "rgba(245, 158, 11, 0.16)" : "rgba(216, 178, 92, 0.16)",
    winLine: isLight ? "#d97706" : "#d8b25c",
    line: isLight ? "rgba(15, 23, 42, 0.2)" : "rgba(148, 163, 184, 0.28)",
  };

  // Background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, totalW, totalH);

  // Header
  ctx.fillStyle = palette.surface;
  ctx.fillRect(0, 0, totalW, headerH);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, headerH);
  ctx.lineTo(totalW, headerH);
  ctx.stroke();

  ctx.fillStyle = palette.text;
  ctx.font = '700 22px "Chakra Petch", "Be Vietnam Pro", sans-serif';
  ctx.fillText(bracket.title || "Bracket 16 Teams", 40, 42);

  const placements = {
    champion: activeMatches["po-final-0"]?.winnerId
      ? bracket.teams.find((t) => t.id === activeMatches["po-final-0"].winnerId)
      : null,
  };
  const subParts = ["Single Elimination 8 Teams · BO3"];
  if (placements.champion) {
    subParts.push(`Champion: ${placements.champion.name}`);
  }
  ctx.fillStyle = palette.gold;
  ctx.font = '600 13px "Be Vietnam Pro", sans-serif';
  ctx.fillText(subParts.join("   |   "), 40, 66);

  ctx.save();
  ctx.translate(0, headerH);

  // Divider for double elimination
  if (layout.dividerY) {
    ctx.strokeStyle = palette.border;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(32, layout.dividerY);
    ctx.lineTo(totalW - 32, layout.dividerY);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Round labels
  ctx.fillStyle = palette.muted;
  ctx.font = '700 12px "Chakra Petch", "Be Vietnam Pro", sans-serif';
  layout.roundLabels.forEach((lbl) => {
    const text = roundLabelResolver ? roundLabelResolver(lbl) : lbl.id;
    ctx.fillText(text.toUpperCase(), lbl.x, lbl.y + 14);
  });

  // Connectors
  layout.connectors.forEach((c) => {
    const midX = c.x1 + (c.x2 - c.x1) * 0.5;
    ctx.strokeStyle = c.teamId ? palette.winLine : palette.line;
    ctx.lineWidth = c.teamId ? 2 : 1.5;
    if (c.dashed) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(c.x1, c.y1);
    ctx.lineTo(midX, c.y1);
    ctx.lineTo(midX, c.y2);
    ctx.lineTo(c.x2, c.y2);
    ctx.stroke();
    ctx.setLineDash([]);
  });

  // Match Cards
  const teamMap = new Map(bracket.teams.map((t) => [t.id, t]));
  Object.entries(layout.positions).forEach(([matchId, pos]) => {
    const match = activeMatches[matchId];
    if (!match) return;

    drawRoundedRect(ctx, pos.x, pos.y, pos.w, pos.h, 3);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = match.status === "live" ? "#38bdf8" : palette.border;
    ctx.lineWidth = match.status === "live" ? 1.5 : 1;
    ctx.stroke();

    // Top bar inside card
    ctx.fillStyle = palette.elevated;
    ctx.fillRect(pos.x + 1, pos.y + 1, pos.w - 2, 20);
    ctx.fillStyle = palette.muted;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillText(`${match.code} · BO${match.bestOf}`, pos.x + 8, pos.y + 14);

    if (match.status === "live") {
      ctx.fillStyle = "#38bdf8";
      ctx.fillText("LIVE", pos.x + pos.w - 34, pos.y + 14);
    }

    // Team rows
    [0, 1].forEach((slot) => {
      const rowY = pos.y + 22 + slot * 30;
      const teamId = match.teamIds[slot];
      const team = teamId ? teamMap.get(teamId) : null;
      const isWinner = Boolean(teamId && match.winnerId === teamId);
      const isLoser = Boolean(teamId && match.loserId === teamId);

      if (isWinner) {
        ctx.fillStyle = palette.goldBg;
        ctx.fillRect(pos.x + 1, rowY, pos.w - 2, 29);
      }

      if (slot === 0) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pos.x, rowY + 30);
        ctx.lineTo(pos.x + pos.w, rowY + 30);
        ctx.stroke();
      }

      // Seed
      ctx.fillStyle = palette.muted;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(team ? `#${team.seed}` : "—", pos.x + 8, rowY + 19);

      // Name
      ctx.fillStyle = isWinner
        ? palette.gold
        : isLoser
        ? palette.muted
        : team
        ? palette.text
        : palette.muted;
      ctx.font = `${isWinner ? "700" : "500"} 12px "Be Vietnam Pro", sans-serif`;
      const nameStr = team ? (team.isBye ? "BYE" : team.name) : "TBD";
      ctx.fillText(truncateText(ctx, nameStr, pos.w - 76), pos.x + 36, rowY + 19);

      // Score
      ctx.fillStyle = isWinner ? palette.gold : palette.text;
      ctx.font = '700 13px "JetBrains Mono", monospace';
      const scoreText = team ? String(match.scores?.[slot] ?? 0) : "-";
      const scoreWidth = ctx.measureText(scoreText).width;
      ctx.fillText(scoreText, pos.x + pos.w - 12 - scoreWidth, rowY + 19);
    });
  });

  ctx.restore();

  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  const safeName = (bracket.title || "bracket-16")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-|-$/g, "");
  link.download = `${safeName || "bracket-16"}.png`;
  link.href = dataUrl;
  link.click();
}

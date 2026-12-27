import { useEffect, useState } from "react";
import { getLineupPortraitStyle, getLineupVideoStyle } from "../data/lineupPortraitAdjustments";

const LINEUP_TIMER_SECONDS = 120;

function getCharacterCostBreakdown(char) {
  if (!char) return { charPoint: 0, lcPoint: 0, totalCost: 0 };
  const charPoint = Number(char[`point${char.eidolon}`] ?? 0);
  const lcPoint =
    char.lightCone && char.superimposition
      ? Number(char.lightCone[char.superimposition] ?? 0)
      : 0;
  return { charPoint, lcPoint, totalCost: charPoint + lcPoint };
}

function getLineupBgUrl(char, resolveAssetUrl) {
  const raw = String(char?.imageFull || char?.imageIcon || "").trim();
  const fileName = raw.split("/").pop() || "";
  const stem = fileName.replace(/(?:Full)?\.(?:png|webp|jpg|jpeg)$/i, "");
  if (stem) {
    return resolveAssetUrl(`images/characters/bg/${stem}.webp`);
  }
  return resolveAssetUrl(char?.imageFull);
}

function formatLineupClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function LineupTimerBar({
  lineupTimer,
  bothCommitted,
  isFinalized,
  isAdmin,
  onToggleLineupTimer,
  onResetLineupTimer,
  videosEnabled,
  onToggleVideos,
  t,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isRunning = Boolean(
    lineupTimer?.startedAt && !lineupTimer?.paused && !bothCommitted && !isFinalized
  );

  useEffect(() => {
    if (!isRunning) return undefined;
    const tick = () => setNowMs(Date.now());
    const initId = setTimeout(tick, 0);
    const id = setInterval(tick, 500);
    return () => {
      clearTimeout(initId);
      clearInterval(id);
    };
  }, [isRunning, lineupTimer?.startedAt]);

  const baseRemaining = Number(lineupTimer?.remaining ?? LINEUP_TIMER_SECONDS);
  const startedAt = Number(lineupTimer?.startedAt || 0);
  const elapsed =
    isRunning && startedAt > 0
      ? Math.max(0, Math.floor((nowMs - startedAt) / 1000))
      : 0;
  const remaining = Math.max(0, baseRemaining - elapsed);
  const isExpired = remaining <= 0;
  const isWarning = remaining > 0 && remaining <= 30 && isRunning;

  const statusText = bothCommitted
    ? t("lineup.timerDone")
    : isExpired
    ? t("lineup.timerExpired")
    : !isRunning && lineupTimer?.paused
    ? t("lineup.timerPaused")
    : null;

  return (
    <div
      className={`lineup-timer-bar ${isRunning ? "is-running" : ""} ${
        isWarning ? "is-warning" : ""
      } ${isExpired ? "is-expired" : ""}`}
      role="region"
      aria-label={t("lineup.timerLabel")}
    >
      <div className="lineup-timer-left">
        <span className="lineup-timer-label">{t("lineup.timerLabel")}</span>
        <span className="lineup-timer-value">{formatLineupClock(remaining)}</span>
        {statusText && <span className="lineup-timer-badge">{statusText}</span>}
      </div>

      <div className="lineup-timer-actions">
        {isAdmin && !isFinalized && (
          <>
            {onToggleLineupTimer && (
              <button
                type="button"
                className="lineup-tool-btn"
                onClick={onToggleLineupTimer}
              >
                {isRunning
                  ? t("lineup.timerPauseBtn")
                  : lineupTimer?.startedAt === null && remaining === LINEUP_TIMER_SECONDS
                  ? t("lineup.timerStartBtn")
                  : t("lineup.timerResumeBtn")}
              </button>
            )}
            {onResetLineupTimer && (
              <button
                type="button"
                className="lineup-tool-btn subtle"
                onClick={onResetLineupTimer}
              >
                {t("lineup.timerResetBtn")}
              </button>
            )}
          </>
        )}
        {onToggleVideos && (
          <button
            type="button"
            className={`lineup-tool-btn subtle ${videosEnabled ? "is-video-on" : ""}`}
            aria-pressed={videosEnabled}
            title={t("lineup.videoToggleTitle")}
            onClick={onToggleVideos}
          >
            {videosEnabled ? t("lineup.videoOn") : t("lineup.videoOff")}
          </button>
        )}
      </div>
    </div>
  );
}
import { useLanguage } from "../context/LanguageContext";

/**
 * LineupStage:
 * - For team1 / team2 after the last draft pick: interactive workspace to arrange
 *   8 picked characters into Node 1 (4 slots) and Node 2 (4 slots), and equip Light Cones.
 * - For host / stream viewers: side-by-side showcase of both teams' arranged Node 1 & Node 2
 *   with animated character video previews (e.g., Castorice).
 */
export default function LineupStage({
  draft,
  team1Name,
  team2Name,
  team1PickIndices,
  team2PickIndices,
  lineup,
  lineupCommitted = { team1: false, team2: false },
  lineupFirstLockTeam = null,
  bossPick,
  role,
  isLocked,
  canEditTeam,
  onUpdateTeamLineup,
  onCommitTeamLineup,
  onUncommitTeamLineup,
  onOpenLCModal,
  onChangeEidolon,
  onChangeSuperimposition,
  resolveAssetUrl,
  getCharacterVideoUrl,
  t1Stats,
  t2Stats,
  team1TotalPoint,
  team2TotalPoint,
  matchResult,
  finalWinner,
  isAdmin = false,
  onUpdateMatchField,
  lineupTimer = null,
  onToggleLineupTimer,
  onResetLineupTimer,
}) {
  const { t } = useLanguage();
  const [selectedItem, setSelectedItem] = useState(null);
  const [dragItem, setDragItem] = useState(null);
  const [dragOverKey, setDragOverKey] = useState(null);
  const [failedVideos, setFailedVideos] = useState(() => new Set());
  const [readyVideos, setReadyVideos] = useState(() => new Set());
  const [hostEditMode, setHostEditMode] = useState(false);
  const isCompactLc = role !== "team1" && role !== "team2";

  const markVideoFailed = (url) => {
    if (!url) return;
    setFailedVideos((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const markVideoReady = (url) => {
    if (!url) return;
    setReadyVideos((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const isHostRole = role === "host";
  const isSingleTeamRole = role === "team1" || role === "team2";
  const bothCommitted = Boolean(lineupCommitted?.team1 && lineupCommitted?.team2);
  const firstLockRevealed = Boolean(
    lineupFirstLockTeam && lineupCommitted?.[lineupFirstLockTeam]
  );
  const showDualGrid = !isSingleTeamRole || bothCommitted || firstLockRevealed;
  const teamsToRender = showDualGrid ? ["team1", "team2"] : [role];
  const videoPrefKey = `hsr_lineup_video_${isSingleTeamRole ? "player" : "viewer"}`;
  const [videosEnabled, setVideosEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem(videoPrefKey);
      if (saved === "true") return true;
      if (saved === "false") return false;
    } catch {
      // ignore storage errors
    }
    return !isSingleTeamRole;
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(videoPrefKey);
      if (saved === "true") setVideosEnabled(true);
      else if (saved === "false") setVideosEnabled(false);
      else setVideosEnabled(!isSingleTeamRole);
    } catch {
      setVideosEnabled(!isSingleTeamRole);
    }
  }, [videoPrefKey, isSingleTeamRole]);

  const effectiveVideosEnabled = isHostRole ? true : videosEnabled;

  const toggleVideosEnabled = () => {
    setVideosEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(videoPrefKey, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const getTeamMeta = (teamKey) => {
    if (teamKey === "team1") {
      return {
        name: team1Name,
        pickIndices: team1PickIndices,
        stats: t1Stats,
        totalPoint: team1TotalPoint,
        scoreData: matchResult.team1,
        accentClass: "team-blue",
      };
    }
    return {
      name: team2Name,
      pickIndices: team2PickIndices,
      stats: t2Stats,
      totalPoint: team2TotalPoint,
      scoreData: matchResult.team2,
      accentClass: "team-red",
    };
  };

  const handleAssignToNode = (teamKey, draftIndex, targetNode) => {
    if (!canEditTeam(teamKey)) return;
    const current = lineup[teamKey] || { node1: [], node2: [] };
    const otherNode = targetNode === "node1" ? "node2" : "node1";

    const nextTarget = current[targetNode].filter((idx) => idx !== draftIndex);
    if (nextTarget.length >= 4) return;
    nextTarget.push(draftIndex);

    const nextOther = current[otherNode].filter((idx) => idx !== draftIndex);

    onUpdateTeamLineup(teamKey, {
      ...current,
      [targetNode]: nextTarget,
      [otherNode]: nextOther,
    });
    setSelectedItem(null);
  };

  const handleRemoveFromNodes = (teamKey, draftIndex) => {
    if (!canEditTeam(teamKey)) return;
    const current = lineup[teamKey] || { node1: [], node2: [] };
    onUpdateTeamLineup(teamKey, {
      node1: current.node1.filter((idx) => idx !== draftIndex),
      node2: current.node2.filter((idx) => idx !== draftIndex),
    });
    if (selectedItem?.draftIndex === draftIndex) {
      setSelectedItem(null);
    }
  };

  const handleReorderInNode = (teamKey, nodeKey, draftIndex, direction) => {
    if (!canEditTeam(teamKey)) return;
    const current = lineup[teamKey] || { node1: [], node2: [] };
    const list = [...current[nodeKey]];
    const pos = list.indexOf(draftIndex);
    const swapPos = pos + direction;
    if (pos === -1 || swapPos < 0 || swapPos >= list.length) return;
    [list[pos], list[swapPos]] = [list[swapPos], list[pos]];
    onUpdateTeamLineup(teamKey, {
      ...current,
      [nodeKey]: list,
    });
  };

  const swapDraftIndices = (teamKey, sourceIdx, targetIdx) => {
    if (!canEditTeam(teamKey) || sourceIdx === targetIdx) return;
    const current = lineup[teamKey] || { node1: [], node2: [] };

    const replaceInList = (list) =>
      list.map((idx) => {
        if (idx === sourceIdx) return targetIdx;
        if (idx === targetIdx) return sourceIdx;
        return idx;
      });

    const sourceInNode =
      current.node1.includes(sourceIdx) || current.node2.includes(sourceIdx);
    const targetInNode =
      current.node1.includes(targetIdx) || current.node2.includes(targetIdx);

    if (sourceInNode || targetInNode) {
      onUpdateTeamLineup(teamKey, {
        node1: replaceInList(current.node1),
        node2: replaceInList(current.node2),
      });
    }
  };

  const handleSwapOrSelect = (teamKey, draftIndex) => {
    if (!canEditTeam(teamKey)) return;

    if (!selectedItem || selectedItem.teamKey !== teamKey) {
      setSelectedItem({ teamKey, draftIndex });
      return;
    }

    if (selectedItem.draftIndex === draftIndex) {
      setSelectedItem(null);
      return;
    }

    swapDraftIndices(teamKey, selectedItem.draftIndex, draftIndex);
    setSelectedItem(null);
  };

  const clearDragState = () => {
    setDragItem(null);
    setDragOverKey(null);
  };

  const handleCardDragStart = (e, teamKey, draftIndex) => {
    if (!canEditTeam(teamKey)) return;
    setDragItem({ teamKey, draftIndex });
    setSelectedItem(null);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(draftIndex));
  };

  const handleDropOnCard = (e, teamKey, targetDraftIndex) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragItem || dragItem.teamKey !== teamKey) {
      clearDragState();
      return;
    }
    swapDraftIndices(teamKey, dragItem.draftIndex, targetDraftIndex);
    clearDragState();
  };

  const handleDropOnNode = (e, teamKey, nodeKey) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragItem || dragItem.teamKey !== teamKey) {
      clearDragState();
      return;
    }
    handleAssignToNode(teamKey, dragItem.draftIndex, nodeKey);
    clearDragState();
  };

  const handleDropOnPool = (e, teamKey) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragItem || dragItem.teamKey !== teamKey) {
      clearDragState();
      return;
    }
    handleRemoveFromNodes(teamKey, dragItem.draftIndex);
    clearDragState();
  };

  const handleAutoFill = (teamKey, pickIndices) => {
    if (!canEditTeam(teamKey)) return;
    const current = lineup[teamKey] || { node1: [], node2: [] };
    const placed = new Set([...current.node1, ...current.node2]);
    const remaining = pickIndices.filter((idx) => draft[idx] && !placed.has(idx));

    const nextN1 = [...current.node1];
    const nextN2 = [...current.node2];
    remaining.forEach((idx) => {
      if (nextN1.length < 4) nextN1.push(idx);
      else if (nextN2.length < 4) nextN2.push(idx);
    });

    onUpdateTeamLineup(teamKey, { node1: nextN1, node2: nextN2 });
    setSelectedItem(null);
  };

  const handleClearNodes = (teamKey) => {
    if (!canEditTeam(teamKey)) return;
    onUpdateTeamLineup(teamKey, { node1: [], node2: [] });
    setSelectedItem(null);
  };

  const renderCharacterCard = (teamKey, draftIndex, location, nodeLength = 0, posIndex = 0) => {
    const char = draft[draftIndex];
    if (!char) return null;

    const editable =
      role === "host" ? hostEditMode && canEditTeam(teamKey) : canEditTeam(teamKey);
    const canEditGear = role === teamKey && editable;
    const rarity = Number(char.rarity) === 5 ? 5 : 4;
    const { charPoint, lcPoint } = getCharacterCostBreakdown(char);

    const rawVideoUrl = effectiveVideosEnabled ? getCharacterVideoUrl(char) : "";
    const videoUrl = rawVideoUrl && !failedVideos.has(rawVideoUrl) ? rawVideoUrl : "";
    const isVideoReady = Boolean(videoUrl && readyVideos.has(videoUrl));
    const portraitBgSrc = getLineupBgUrl(char, resolveAssetUrl);
    const portraitFallbackSrc = resolveAssetUrl(char.imageFull);
    const portraitStyle = getLineupPortraitStyle(char);
    const isSelected =
      selectedItem?.teamKey === teamKey && selectedItem?.draftIndex === draftIndex;
    const isDragging =
      dragItem?.teamKey === teamKey && dragItem?.draftIndex === draftIndex;
    const cardDropKey = `card-${teamKey}-${draftIndex}`;
    const isDragOverCard = dragOverKey === cardDropKey && !isDragging;
    const current = lineup[teamKey] || { node1: [], node2: [] };
    const otherNode = location === "node1" ? "node2" : "node1";
    const canMoveToOtherNode = (current[otherNode] || []).length < 4;

    return (
      <div
        key={draftIndex}
        draggable={editable}
        onDragStart={(e) => handleCardDragStart(e, teamKey, draftIndex)}
        onDragOver={(e) => {
          if (!editable || !dragItem || dragItem.teamKey !== teamKey || isDragging) return;
          e.preventDefault();
          e.stopPropagation();
          setDragOverKey(cardDropKey);
        }}
        onDragLeave={() => {
          if (dragOverKey === cardDropKey) setDragOverKey(null);
        }}
        onDrop={(e) => editable && handleDropOnCard(e, teamKey, draftIndex)}
        onDragEnd={clearDragState}
        className={`lineup-char-card rarity-${rarity} ${editable ? "is-editable" : ""} ${
          isSelected ? "is-selected" : ""
        } ${isDragging ? "is-dragging" : ""} ${isDragOverCard ? "is-drag-over" : ""} ${
          isVideoReady ? "has-video" : ""
        }`}
        onClick={() => editable && handleSwapOrSelect(teamKey, draftIndex)}
      >
        <div className="lineup-media-wrap">
          <img
            className="lineup-card-portrait"
            style={portraitStyle}
            src={portraitBgSrc}
            onError={(e) => {
              if (portraitFallbackSrc && e.currentTarget.dataset.fallbackApplied !== "1") {
                e.currentTarget.dataset.fallbackApplied = "1";
                e.currentTarget.src = portraitFallbackSrc;
              }
            }}
            alt={char.characterName}
          />
          {videoUrl && (
            <video
              ref={(el) => {
                if (el && el.readyState >= 4 && !isVideoReady) {
                  markVideoReady(videoUrl);
                  el.play().catch(() => {});
                }
              }}
              className={`lineup-card-video ${isVideoReady ? "is-ready" : ""}`}
              style={getLineupVideoStyle(char)}
              src={videoUrl}
              loop
              muted
              playsInline
              preload="auto"
              onCanPlayThrough={(e) => {
                markVideoReady(videoUrl);
                e.currentTarget.play().catch(() => {});
              }}
              onError={() => markVideoFailed(videoUrl)}
            />
          )}

          {/* Top HUD: Name (left) + Eidolon & Cost (right) */}
          <div className="lineup-card-top">
            <span className="lineup-card-top-name" title={char.characterName}>
              {char.characterName}
            </span>
            <div className="lineup-card-top-right">
              <select
                className="slot-tier-select"
                aria-label={t("lineup.eidolonAria", { name: char.characterName })}
                disabled={!canEditGear}
                value={char.eidolon || "E0"}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onChangeEidolon(draftIndex, e.target.value)}
              >
                <option value="E0">E0</option>
                <option value="E1">E1</option>
                <option value="E2">E2</option>
                <option value="E3">E3</option>
                <option value="E4">E4</option>
                <option value="E5">E5</option>
                <option value="E6">E6</option>
              </select>

              <span className="slot-cost-pill">{charPoint.toFixed(1)}</span>
            </div>
          </div>

          {/* Bottom HUD: Light Cone + Name */}
          <div className="lineup-card-bottom">
            {char.lightConeImage ? (
              <div
                className={`lineup-lc-row ${isCompactLc ? "compact " : ""}${canEditGear ? "is-clickable" : ""}`}
                onClick={(e) => {
                  if (!canEditGear) return;
                  e.stopPropagation();
                  onOpenLCModal(draftIndex);
                }}
                title={
                  canEditGear
                    ? t("lineup.lcChangeTitle", { lc: char.lightCone?.lightConeName || "Light Cone" })
                    : char.lightCone?.lightConeName || "Light Cone"
                }
              >
                <img
                  className="lineup-lc-thumb"
                  src={resolveAssetUrl(char.lightConeImage)}
                  alt={char.lightCone?.lightConeName || "Light Cone"}
                />
                {isCompactLc ? (
                  <div className="lineup-lc-sub-row compact-stack">
                    <span className="slot-lc-cost">+{lcPoint.toFixed(1)}</span>
                    <select
                      className="slot-tier-select"
                      aria-label={t("lineup.lcSuperAria", { name: char.characterName })}
                      disabled={!canEditGear}
                      value={char.superimposition || "S1"}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => onChangeSuperimposition(draftIndex, e.target.value)}
                    >
                      <option value="S1">S1</option>
                      <option value="S2">S2</option>
                      <option value="S3">S3</option>
                      <option value="S4">S4</option>
                      <option value="S5">S5</option>
                    </select>
                  </div>
                ) : (
                  <div className="lineup-lc-info">
                    <span className="lineup-lc-name">
                      {char.lightCone?.lightConeName || t("lineup.lcDefaultName")}
                    </span>
                    <div className="lineup-lc-sub-row">
                      <select
                        className="slot-tier-select"
                        aria-label={t("lineup.lcSuperAria", { name: char.characterName })}
                        disabled={!canEditGear}
                        value={char.superimposition || "S1"}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onChangeSuperimposition(draftIndex, e.target.value)}
                      >
                        <option value="S1">S1</option>
                        <option value="S2">S2</option>
                        <option value="S3">S3</option>
                        <option value="S4">S4</option>
                        <option value="S5">S5</option>
                      </select>
                      <span className="slot-lc-cost">+{lcPoint.toFixed(1)}</span>
                    </div>
                  </div>
                )}
              </div>
            ) : canEditGear ? (
              <button
                type="button"
                className="lineup-add-lc-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLCModal(draftIndex);
                }}
              >
                {t("lineup.addLcBtn")}
              </button>
            ) : null}
          </div>
        </div>

        {/* Arrangement Action Bar (only when editable) */}
        {editable && (
          <div className="lineup-card-actions" onClick={(e) => e.stopPropagation()}>
            {location === "pool" ? (
              <>
                <button
                  type="button"
                  className="lineup-act-btn"
                  disabled={current.node1.length >= 4}
                  onClick={() => handleAssignToNode(teamKey, draftIndex, "node1")}
                >
                  + Node 1
                </button>
                <button
                  type="button"
                  className="lineup-act-btn"
                  disabled={current.node2.length >= 4}
                  onClick={() => handleAssignToNode(teamKey, draftIndex, "node2")}
                >
                  + Node 2
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="lineup-act-btn icon-only"
                  disabled={posIndex === 0}
                  title={t("lineup.moveLeft")}
                  aria-label={t("lineup.moveLeft")}
                  onClick={() => handleReorderInNode(teamKey, location, draftIndex, -1)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="lineup-act-btn icon-only"
                  disabled={posIndex >= nodeLength - 1}
                  title={t("lineup.moveRight")}
                  aria-label={t("lineup.moveRight")}
                  onClick={() => handleReorderInNode(teamKey, location, draftIndex, 1)}
                >
                  ›
                </button>
                <button
                  type="button"
                  className="lineup-act-btn"
                  disabled={!canMoveToOtherNode}
                  title={
                    canMoveToOtherNode
                      ? t("lineup.moveToNode", { node: otherNode === "node1" ? "Node 1" : "Node 2" })
                      : t("lineup.nodeFull", { node: otherNode === "node1" ? "Node 1" : "Node 2" })
                  }
                  onClick={() => handleAssignToNode(teamKey, draftIndex, otherNode)}
                >
                  → {otherNode === "node1" ? "N1" : "N2"}
                </button>
                <button
                  type="button"
                  className="lineup-act-btn danger icon-only"
                  title={t("lineup.removeFromNode")}
                  aria-label={t("lineup.removeFromNode")}
                  onClick={() => handleRemoveFromNodes(teamKey, draftIndex)}
                >
                  ×
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderNodeBlock = (teamKey, nodeKey, nodeTitle, bossItem, nodeIndices) => {
    const editable =
      role === "host" ? hostEditMode && canEditTeam(teamKey) : canEditTeam(teamKey);
    const hasSelectionForTeam = selectedItem?.teamKey === teamKey;
    const hasDragForTeam = dragItem?.teamKey === teamKey;
    const nodeDropKey = `node-${teamKey}-${nodeKey}`;
    const isDragOverNode = dragOverKey === nodeDropKey;
    const emptySlotCount = Math.max(0, 4 - nodeIndices.length);
    const nodeCost = nodeIndices.reduce(
      (sum, draftIdx) => sum + getCharacterCostBreakdown(draft[draftIdx]).totalCost,
      0
    );

    return (
      <div
        className={`lineup-node-panel ${isDragOverNode ? "is-drag-over" : ""}`}
        onDragOver={(e) => {
          if (!editable || !hasDragForTeam || nodeIndices.length >= 4) return;
          e.preventDefault();
          setDragOverKey(nodeDropKey);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget) && dragOverKey === nodeDropKey) {
            setDragOverKey(null);
          }
        }}
        onDrop={(e) => editable && handleDropOnNode(e, teamKey, nodeKey)}
      >
        <div className="lineup-node-header">
          <div className="lineup-node-title-group">
            <h3 className="lineup-node-title">{nodeTitle}</h3>
            <span className={`lineup-count-pill ${nodeIndices.length === 4 ? "is-full" : ""}`}>
              {nodeIndices.length}/4
            </span>
            <span className="lineup-node-cost-pill">
              Cost: <strong>{nodeCost.toFixed(1)}</strong>
            </span>
          </div>

          {bossItem && (
            <div className="lineup-node-boss">
              <img src={resolveAssetUrl(bossItem.image)} alt={bossItem.name} />
              <span>{bossItem.name}</span>
            </div>
          )}
        </div>

        <div className="lineup-node-slots">
          {nodeIndices.map((draftIdx, posIdx) =>
            renderCharacterCard(teamKey, draftIdx, nodeKey, nodeIndices.length, posIdx)
          )}

          {Array.from({ length: emptySlotCount }).map((_, emptyIdx) => {
            const slotNumber = nodeIndices.length + emptyIdx + 1;
            const canClickEmpty = editable && hasSelectionForTeam;
            return (
              <button
                key={`empty-${nodeKey}-${emptyIdx}`}
                type="button"
                disabled={!canClickEmpty}
                className={`lineup-empty-slot ${
                  canClickEmpty || (editable && hasDragForTeam) ? "is-drop-ready" : ""
                }`}
                onClick={() =>
                  canClickEmpty &&
                  handleAssignToNode(teamKey, selectedItem.draftIndex, nodeKey)
                }
              >
                <span className="lineup-empty-pos">{t("lineup.slotPosition", { slot: slotNumber })}</span>
                <span className="lineup-empty-hint">
                  {hasDragForTeam
                    ? t("lineup.dropHere")
                    : canClickEmpty
                    ? t("lineup.clickToPlace")
                    : editable
                    ? t("lineup.dragOrSelect")
                    : t("lineup.empty")}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section
      className={`lineup-stage ${showDualGrid ? "is-dual-team" : "is-single-team"}`}
      aria-label={t("lineup.stageAria")}
    >
      {matchResult?.isFinalized ? (
        role !== "host" && (
          <div className="lineup-media-bar">
            <button
              type="button"
              className={`lineup-tool-btn subtle ${videosEnabled ? "is-video-on" : ""}`}
              aria-pressed={videosEnabled}
              title={t("lineup.videoToggleTitle")}
              onClick={toggleVideosEnabled}
            >
              {videosEnabled ? t("lineup.videoOn") : t("lineup.videoOff")}
            </button>
          </div>
        )
      ) : (
        <LineupTimerBar
          lineupTimer={lineupTimer}
          bothCommitted={Boolean(lineupCommitted?.team1 && lineupCommitted?.team2)}
          isFinalized={Boolean(matchResult?.isFinalized)}
          isAdmin={isAdmin}
          onToggleLineupTimer={onToggleLineupTimer}
          onResetLineupTimer={onResetLineupTimer}
          videosEnabled={videosEnabled}
          onToggleVideos={role === "host" ? undefined : toggleVideosEnabled}
          t={t}
        />
      )}

      {finalWinner && (
        <div className="lineup-winner-banner">
          {finalWinner === "DRAW"
            ? t("lineup.drawBanner", { s1: team1TotalPoint.toFixed(2), s2: team2TotalPoint.toFixed(2) })
            : t("lineup.winnerBanner", { winner: finalWinner, s1: team1TotalPoint.toFixed(2), s2: team2TotalPoint.toFixed(2) })}
        </div>
      )}

      <div className={`lineup-teams-grid ${showDualGrid ? "dual" : "single"}`}>
        {teamsToRender.map((teamKey) => {
          const meta = getTeamMeta(teamKey);
          const teamLineup = lineup[teamKey] || { node1: [], node2: [] };
          const placedSet = new Set([...teamLineup.node1, ...teamLineup.node2]);
          const unassignedIndices = meta.pickIndices.filter(
            (idx) => draft[idx] && !placedSet.has(idx)
          );
          const editable =
            role === "host" ? hostEditMode && canEditTeam(teamKey) : canEditTeam(teamKey);
          const placedTotal = teamLineup.node1.length + teamLineup.node2.length;
          const isLineupComplete =
            teamLineup.node1.length === 4 && teamLineup.node2.length === 4;
          const isCommitted = Boolean(lineupCommitted?.[teamKey]);
          const isFirstLockTeam = lineupFirstLockTeam === teamKey;
          const isRevealed =
            bothCommitted || (isFirstLockTeam && Boolean(lineupCommitted?.[teamKey]));
          const isHiddenFromViewer = !isRevealed && role !== teamKey;

          return (
            <article
              key={teamKey}
              className={`lineup-team-board ${meta.accentClass}`}
              aria-label={t("lineup.teamAria", { name: meta.name })}
            >
              <header className="lineup-team-header">
                <div className="lineup-team-identity">
                  <h2 title={meta.name}>{meta.name}</h2>
                  {isFirstLockTeam && (
                    <span className="lineup-commit-pill is-first-lock">
                      {t("lineup.firstLockBadge")}
                    </span>
                  )}
                  <span
                    className={`lineup-commit-pill ${isCommitted ? "is-committed" : "is-pending"}`}
                  >
                    {isCommitted ? t("lineup.committedBadge") : t("lineup.uncommittedBadge")}
                  </span>
                </div>

                <div className="lineup-team-telemetry">
                  <span className="telemetry-pill">
                    Cost: <strong>{meta.stats.totalCost.toFixed(1)}</strong>
                  </span>
                  <span className="telemetry-pill highlight">
                    {t("lineup.totalLabel")} <strong>{meta.totalPoint.toFixed(2)}</strong>
                  </span>
                </div>
              </header>

              {(isAdmin || matchResult?.isFinalized) && (
                <div className="lineup-cycle-strip" aria-label={t("lineup.cycleStripAria", { name: meta.name })}>
                  {isAdmin && onUpdateMatchField ? (
                    <>
                      <label className="lineup-cycle-field">
                        <span>{t("lineup.half1")}</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={meta.scoreData?.firstHalf ?? 0}
                          onChange={(e) =>
                            onUpdateMatchField(teamKey, "firstHalf", e.target.value)
                          }
                        />
                      </label>
                      <label className="lineup-cycle-field">
                        <span>{t("lineup.half2")}</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={meta.scoreData?.secondHalf ?? 0}
                          onChange={(e) =>
                            onUpdateMatchField(teamKey, "secondHalf", e.target.value)
                          }
                        />
                      </label>
                      <label className="lineup-cycle-field">
                        <span>Deaths</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={meta.scoreData?.deaths ?? 0}
                          onChange={(e) =>
                            onUpdateMatchField(teamKey, "deaths", e.target.value)
                          }
                        />
                      </label>
                      <label className="lineup-cycle-field">
                        <span>{t("lineup.penalty")}</span>
                        <input
                          type="number"
                          min="0"
                          step="0.25"
                          value={meta.scoreData?.penalty ?? 0}
                          onChange={(e) =>
                            onUpdateMatchField(teamKey, "penalty", e.target.value)
                          }
                        />
                      </label>
                    </>
                  ) : (
                    <div className="lineup-cycle-readonly">
                      <span>{t("lineup.half1")}: <strong>{meta.scoreData?.firstHalf ?? 0}</strong></span>
                      <span>{t("lineup.half2")}: <strong>{meta.scoreData?.secondHalf ?? 0}</strong></span>
                      <span>{t("lineup.deaths")}: <strong>{meta.scoreData?.deaths ?? 0}</strong></span>
                      <span>{t("lineup.penalty")}: <strong>{meta.scoreData?.penalty ?? 0}</strong></span>
                    </div>
                  )}
                </div>
              )}

              {editable && (
                <div className="lineup-toolbar">
                  {role !== "host" && (
                    <p className="lineup-instruction">
                      {isLocked
                        ? t("lineup.lockedNotice")
                        : selectedItem?.teamKey === teamKey
                        ? t("lineup.selectedCharNotice")
                        : t("lineup.defaultLineupNotice")}
                    </p>
                  )}
                  <div className="lineup-toolbar-btns">
                    {unassignedIndices.length > 0 && (
                      <button
                        type="button"
                        className="lineup-tool-btn"
                        onClick={() => handleAutoFill(teamKey, meta.pickIndices)}
                      >
                        {t("lineup.autoArrange")}
                      </button>
                    )}
                    {placedTotal > 0 && (
                      <button
                        type="button"
                        className="lineup-tool-btn subtle"
                        onClick={() => handleClearNodes(teamKey)}
                      >
                        {t("lineup.resetArrange")}
                      </button>
                    )}
                    {onCommitTeamLineup && !isCommitted && role !== "host" && (
                      <button
                        type="button"
                        className="lineup-commit-btn"
                        disabled={isLocked || !isLineupComplete}
                        title={!isLineupComplete ? t("lineup.commitIncompleteTitle") : undefined}
                        onClick={() => onCommitTeamLineup(teamKey)}
                      >
                        {t("lineup.commitLineup")}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isHiddenFromViewer ? (
                <div className="lineup-hidden-notice">
                  <strong>{t("lineup.hiddenTitle", { name: meta.name })}</strong>
                  {lineupFirstLockTeam && !isFirstLockTeam && isCommitted ? (
                    <p>{t("lineup.secondLockHiddenDesc")}</p>
                  ) : (
                    <p>
                      {t("lineup.hiddenDescStart")}
                      <strong>{t("lineup.commitLineup")}</strong>
                      {t("lineup.hiddenDescEnd")}
                    </p>
                  )}
                </div>
              ) : (
                <div
                  className={`lineup-workspace-split ${
                    unassignedIndices.length > 0 ||
                    (editable && dragItem?.teamKey === teamKey)
                      ? "has-pool"
                      : ""
                  }`}
                >

              {/* Unassigned Pool (visible on left for easy left-to-right drag into Node 1 / Node 2) */}
              {(unassignedIndices.length > 0 ||
                (editable && dragItem?.teamKey === teamKey)) && (
                <div
                  className={`lineup-pool-panel ${
                    dragOverKey === `pool-${teamKey}` ? "is-drag-over" : ""
                  }`}
                  onDragOver={(e) => {
                    if (!editable || dragItem?.teamKey !== teamKey) return;
                    e.preventDefault();
                    setDragOverKey(`pool-${teamKey}`);
                  }}
                  onDragLeave={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget) &&
                      dragOverKey === `pool-${teamKey}`
                    ) {
                      setDragOverKey(null);
                    }
                  }}
                  onDrop={(e) => editable && handleDropOnPool(e, teamKey)}
                >
                  <div className="lineup-pool-header">
                    <span>{t("lineup.unassignedHeading", { count: unassignedIndices.length })}</span>
                    {editable && (
                      <span className="lineup-pool-tip">
                        {t("lineup.unassignedHint")}
                      </span>
                    )}
                  </div>
                  {unassignedIndices.length > 0 ? (
                    <div className="lineup-pool-grid">
                      {unassignedIndices.map((draftIdx) =>
                        renderCharacterCard(teamKey, draftIdx, "pool")
                      )}
                    </div>
                  ) : (
                    <div className="lineup-pool-drop-hint">
                      {t("lineup.dropToUnassign")}
                    </div>
                  )}
                </div>
              )}

              {/* Node 1 & Node 2 */}
              <div className="lineup-nodes-stack">
                {renderNodeBlock(
                  teamKey,
                  "node1",
                  t("lineup.node1Title"),
                  bossPick[0] || null,
                  teamLineup.node1
                )}
                {renderNodeBlock(
                  teamKey,
                  "node2",
                  t("lineup.node2Title"),
                  bossPick[1] || null,
                  teamLineup.node2
                )}
              </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {role === "host" && !isLocked && (
        <div className="lineup-host-edit-footer">
          <div className="lineup-host-slot-left">
            {onUncommitTeamLineup && Boolean(lineupCommitted?.team1) && (
              <button
                type="button"
                className="lineup-tool-btn subtle"
                onClick={() => onUncommitTeamLineup("team1")}
              >
                {t("lineup.unlockTeam", { team: team1Name })}
              </button>
            )}
          </div>

          <div className="lineup-host-slot-center">
            <button
              type="button"
              className={`lineup-tool-btn ${hostEditMode ? "active" : ""}`}
              onClick={() => setHostEditMode((v) => !v)}
            >
              {hostEditMode
                ? t("lineup.hostDoneEdit")
                : t("lineup.hostStartEdit")}
            </button>
          </div>

          <div className="lineup-host-slot-right">
            {onUncommitTeamLineup && Boolean(lineupCommitted?.team2) && (
              <button
                type="button"
                className="lineup-tool-btn subtle"
                onClick={() => onUncommitTeamLineup("team2")}
              >
                {t("lineup.unlockTeam", { team: team2Name })}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

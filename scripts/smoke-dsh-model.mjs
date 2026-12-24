import { createServer } from "node:http";

/** Deterministic OpenAI-compatible loopback model used only by isolated smoke. */
export async function startDshModelStub(workA, workB) {
  const requests = [];
  let reorderWorkId = null;
  let approveWorkId = null;
  let completedDelegateId = null;
  let captionCardId = null;
  let legacyRuntimeRequests = 0;
  let backgroundDshRequests = 0;
  let r35DraftAttempts = 0;
  let heldSocketClosed = 0;
  let afterCancelSeen = false;
  const structuredDraft = (token, variant = 0) => JSON.stringify({
    status: "draft",
    title: variant === 0 ? "后台候选" : "恢复候选", body: token,
    tags: variant === 0 ? ["后台", "样本"] : ["恢复", "重试"],
    cards: variant === 0 ? [
      { title: "第一张卡", caption: "这是第一张卡片的审阅文案。" },
      { title: "第二张卡", caption: "这是第二张卡片的审阅文案。" },
      { title: "第三张卡", caption: "这是第三张卡片的审阅文案。" },
      { title: "第四张卡", caption: "这是第四张卡片的审阅文案。" },
    ] : [
      { title: "恢复起笔", caption: "恢复时先核对上一张卡片的真实文案。" },
      { title: "确认前停", caption: "确认之前保留原稿，不把准备当成保存。" },
      { title: "修订已变", caption: "发现修订变化后重新生成预览再确认。" },
      { title: "未知不猜", caption: "遇到未知结果不编造成功，等待核对。" },
    ],
  });
  const classify = (text) => {
    const a = text.includes(workA) || text.includes("隔离委托甲-R28");
    const b = text.includes(workB) || text.includes("隔离委托乙-R28");
    return a && !b ? "A" : b && !a ? "B" : a && b ? "MIXED" : "MISSING";
  };
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const draftPrompt = Array.isArray(body.messages) && body.messages.some((message) => JSON.stringify(message.content).includes("[MediaDesk DSH draft]"));
      const isOfficialDsh = draftPrompt || (Array.isArray(body.tools) && body.tools.some((tool) => tool.function?.name === "delegates_list"));
      if (!isOfficialDsh) {
        legacyRuntimeRequests += 1;
        // Keep the legacy runner waiting without granting a model completion; it
        // remains outside the official request count and releases on app close.
        return;
      }
      if (JSON.stringify(body.messages).includes("AFTER_CANCEL_R39")) afterCancelSeen = true;
      if (draftPrompt) {
        backgroundDshRequests += 1;
        const storyMessages = JSON.stringify(body.messages);
        if (storyMessages.includes("STORY_GENERATE_R132") || storyMessages.includes("雨夜摄影的三步练习")) {
          const delta = (value, finish) => `data: ${JSON.stringify({ id: "electron-story", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
          response.writeHead(200, { "content-type": "text/event-stream" });
          response.end(delta({ role: "assistant", content: structuredDraft("STORY_GENERATE_R132") }, null) + delta({}, "stop")
            + `data: ${JSON.stringify({ id: "electron-story", choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } })}\n\ndata: [DONE]\n\n`);
          return;
        }
        if (JSON.stringify(body.messages).includes("隔离委托甲-R38")) {
          const delta = (value, finish) => `data: ${JSON.stringify({ id: "electron-bg", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
          response.writeHead(200, { "content-type": "text/event-stream" });
          response.end(delta({ role: "assistant", content: structuredDraft("DSH-AGENT-CREATED-R38") }, null) + delta({}, "stop")
            + `data: ${JSON.stringify({ id: "electron-bg", choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7, prompt_tokens_details: { cached_tokens: 2 } } })}\n\ndata: [DONE]\n\n`);
          return;
        }
        if (JSON.stringify(body.messages).includes("隔离委托甲-R35")) {
          r35DraftAttempts += 1;
          if (r35DraftAttempts >= 2) {
            const delta = (value, finish) => `data: ${JSON.stringify({ id: "electron-bg", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
            response.writeHead(200, { "content-type": "text/event-stream" });
            response.end(delta({ role: "assistant", content: structuredDraft("DSH-RESUMED-R35", 1) }, null) + delta({}, "stop")
              + `data: ${JSON.stringify({ id: "electron-bg", choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7, prompt_tokens_details: { cached_tokens: 2 } } })}\n\ndata: [DONE]\n\n`);
            return;
          }
        }
        if (draftPrompt && JSON.stringify(body.messages).includes("隔离委托甲-R34")) {
          const delta = (value, finish) => `data: ${JSON.stringify({ id: "electron-bg", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
          response.writeHead(200, { "content-type": "text/event-stream" });
          response.end(delta({ role: "assistant", content: structuredDraft("DSH-ELECTRON-DRAFT-R34") }, null) + delta({}, "stop")
            + `data: ${JSON.stringify({ id: "electron-bg", choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7, prompt_tokens_details: { cached_tokens: 2 } } })}\n\ndata: [DONE]\n\n`);
          return;
        }
        // Keep the official background session open without a completion; this
        // lets interactive pause/revoke tests proceed deterministically.
        return;
      }
      const toolTexts = body.messages.filter((message) => message.role === "tool").map((message) => typeof message.content === "string" ? message.content : JSON.stringify(message.content));
      const toolText = toolTexts.join("\n");
      const latestToolText = toolTexts.at(-1) ?? "";
      const userTexts = body.messages.filter((message) => message.role === "user").map((message) => typeof message.content === "string" ? message.content : JSON.stringify(message.content));
      const latestUserText = userTexts.at(-1) ?? "";
      if (latestUserText.includes("AFTER_CANCEL_R39")) afterCancelSeen = true;
      const lastRole = body.messages.at(-1)?.role;
      requests.push({ roles: body.messages.map((message) => message.role), tools: (body.tools ?? []).map((tool) => tool.function?.name), bearer: request.headers.authorization, toolText, latestToolText });
      if (latestUserText.includes("HOLD_R39")) {
        request.socket.once("close", () => { heldSocketClosed += 1; });
        return;
      }
      const delta = (value, finish) => `data: ${JSON.stringify({ id: "electron-fixture", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      const toolCall = (id, name, args) => ({ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } });
      let call = null;
      let finalText = null;
      const pauseTurn = latestUserText.includes("PAUSE_R30") || latestUserText.includes("PAUSE_R35");
      const revokeTurn = latestUserText.includes("REVOKE_R31");
      const observeTurn = latestUserText.includes("PAUSE_OBSERVE_R");
      const resumeTurn = latestUserText.includes("RESUME_R35") && !latestUserText.includes("RESUME_OBSERVE_R35");
      const observeResumeTurn = latestUserText.includes("RESUME_OBSERVE_R35");
      const cancelScheduleTurn = latestUserText.includes("CANCEL_SCHEDULE_R32");
      const observeScheduleTurn = latestUserText.includes("SCHEDULE_OBSERVE_R32");
      const reorderTurn = latestUserText.includes("REORDER_R33");
      const observeReorderTurn = latestUserText.includes("REORDER_OBSERVE_R33");
      const editTurn = latestUserText.includes("EDIT_R41") && !latestUserText.includes("EDIT_OBSERVE_R41");
      const observeEditTurn = latestUserText.includes("EDIT_OBSERVE_R41");
      const titleTurn = latestUserText.includes("TITLE_R42") && !latestUserText.includes("TITLE_OBSERVE_R42");
      const observeTitleTurn = latestUserText.includes("TITLE_OBSERVE_R42");
      const approveTurn = latestUserText.includes("APPROVE_R40") && !latestUserText.includes("APPROVE_OBSERVE_R40");
      const observeApproveTurn = latestUserText.includes("APPROVE_OBSERVE_R40");
      const tagsTurn = latestUserText.includes("TAGS_R43") && !latestUserText.includes("TAGS_OBSERVE_R43");
      const observeTagsTurn = latestUserText.includes("TAGS_OBSERVE_R43");
      const importTurn = latestUserText.includes("IMPORT_R44") && !latestUserText.includes("IMPORT_OBSERVE_R44");
      const observeImportTurn = latestUserText.includes("IMPORT_OBSERVE_R44");
      const captionTurn = latestUserText.includes("CAPTION_R45") && !latestUserText.includes("CAPTION_OBSERVE_R45");
      const observeCaptionTurn = latestUserText.includes("CAPTION_OBSERVE_R45");
      const cardTitleTurn = latestUserText.includes("CARD_TITLE_R48") && !latestUserText.includes("CARD_TITLE_OBSERVE_R48");
      const observeCardTitleTurn = latestUserText.includes("CARD_TITLE_OBSERVE_R48");
      if (latestUserText.includes("STORY_GENERATE_R132")) {
        if (lastRole !== "tool") call = toolCall("call_story_generate", "story_generate", { goal: "雨夜摄影的三步练习" });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          finalText = result?.status === "candidate_saved" && result.reviewRequired === true && typeof result.candidateId === "string"
            ? `ELECTRON-R132-STORY=${result.title}:${result.candidateId}:${result.reviewRequired}:${result.status}`
            : "ELECTRON-R132-INVALID-TOOL-RESULT";
        }
      } else if (cardTitleTurn || observeCardTitleTurn) {
        if (lastRole !== "tool") call = toolCall("call_card_title_cards", "work_cards_list", { workId: approveWorkId });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (result?.workId === approveWorkId && Array.isArray(result?.xhs?.cards)) {
            if (observeCardTitleTurn) finalText = `ELECTRON-R48-CARD_TITLE=${result.xhs.cards[0].title}:${result.xhs.approval}:r${result.xhs.revision}`;
            else { captionCardId = result.xhs.cards[0].id; call = toolCall("call_card_title_request", "work_edit_card_title_request", { workId: approveWorkId, edition: "xhs", revision: result.xhs.revision, cardId: captionCardId, title: "新的卡片标题" }); }
          } else if (result?.status === "confirmation_required" && result.kind === "work.edit") finalText = "ELECTRON-R48-CARD_TITLE-PENDING；等待用户在左栏确认。";
          else finalText = "ELECTRON-R48-INVALID-TOOL-RESULT";
        }
      } else if (captionTurn || observeCaptionTurn) {
        if (lastRole !== "tool") call = toolCall("call_caption_cards", "work_cards_list", { workId: approveWorkId });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (result?.workId === approveWorkId && Array.isArray(result?.xhs?.cards)) {
            if (observeCaptionTurn) finalText = `ELECTRON-R45-CAPTION=${result.xhs.cards[0].caption}:${result.xhs.approval}:r${result.xhs.revision}`;
            else { captionCardId = result.xhs.cards[0].id; call = toolCall("call_caption_request", "work_edit_card_caption_request", { workId: approveWorkId, edition: "xhs", revision: result.xhs.revision, cardId: captionCardId, caption: "新的卡片正文文案" }); }
          } else if (result?.status === "confirmation_required" && result.kind === "work.edit") finalText = "ELECTRON-R45-CAPTION-PENDING；等待用户在左栏确认。";
          else finalText = "ELECTRON-R45-INVALID-TOOL-RESULT";
        }
      } else       if (importTurn || observeImportTurn) {
        if (observeImportTurn && lastRole !== "tool") call = toolCall("call_import_observe", "work_cards_list", { workId: approveWorkId });
        else if (observeImportTurn) {
          let observed = null;
          try { observed = JSON.parse(latestToolText); } catch { observed = null; }
          finalText = observed?.workId === approveWorkId && Array.isArray(observed?.xhs?.cards)
            ? `ELECTRON-R44-IMPORT=${observed.xhs.body}:${observed.xhs.approval}:r${observed.xhs.revision}`
            : "ELECTRON-R44-INVALID-OBSERVE";
        }
        else if (lastRole !== "tool") call = toolCall("call_import_delegates", "delegates_list", { limit: 10 });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (Array.isArray(result?.delegates)) {
            const source = result.delegates.find((row) => row.draftId === "隔离委托甲-R38");
            if (source) completedDelegateId = source.id;
            call = source ? toolCall("call_import_cards", "work_cards_list", { workId: approveWorkId }) : null;
            if (!call) finalText = "ELECTRON-R44-DELEGATE-MISSING";
          } else if (result?.workId === approveWorkId && Array.isArray(result?.xhs?.cards)) {
            call = toolCall("call_import_request", "work_import_delegate_request", { workId: approveWorkId, edition: "xhs", revision: result.xhs.revision, delegateId: completedDelegateId });
          } else if (result?.status === "confirmation_required" && result.kind === "work.edit") {
            finalText = "ELECTRON-R44-IMPORT-PENDING；等待用户在左栏确认。";
          } else if (result?.status === "ok" && observeImportTurn) {
            finalText = `ELECTRON-R44-IMPORT=已完成候选已写入`;
          } else finalText = "ELECTRON-R44-INVALID-TOOL-RESULT";
        }
      } else if (tagsTurn || observeTagsTurn) {
        if (lastRole !== "tool") call = toolCall("call_tags_cards", "work_cards_list", { workId: approveWorkId });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (result?.workId === approveWorkId && Array.isArray(result?.xhs?.cards)) {
            if (observeTagsTurn) finalText = `ELECTRON-R43-TAGS=${result.xhs.tags.join("+")}:${result.xhs.approval}:r${result.xhs.revision}`;
            else call = toolCall("call_tags_request", "work_edit_tags_request", { workId: approveWorkId, edition: "xhs", revision: result.xhs.revision, tags: ["克制表达", "真实故事"] });
          } else if (result?.status === "confirmation_required" && result.kind === "work.edit") {
            finalText = "ELECTRON-R43-TAGS-PENDING；等待用户在左栏确认。";
          } else finalText = "ELECTRON-R43-INVALID-TOOL-RESULT";
        }
      } else if (titleTurn || observeTitleTurn) {
        if (lastRole !== "tool") call = toolCall("call_title_cards", "work_cards_list", { workId: approveWorkId });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (result?.workId === approveWorkId && Array.isArray(result?.xhs?.cards)) {
            if (observeTitleTurn) finalText = `ELECTRON-R42-TITLE=${result.xhs.title}:${result.xhs.approval}:r${result.xhs.revision}`;
            else call = toolCall("call_title_request", "work_edit_title_request", { workId: approveWorkId, edition: "xhs", revision: result.xhs.revision, title: "更克制的故事标题" });
          } else if (result?.status === "confirmation_required" && result.kind === "work.edit") {
            finalText = "ELECTRON-R42-TITLE-PENDING；等待用户在左栏确认。";
          } else finalText = "ELECTRON-R42-INVALID-TOOL-RESULT";
        }
      } else if (editTurn || observeEditTurn) {
        if (lastRole !== "tool") call = toolCall("call_edit_cards", "work_cards_list", { workId: approveWorkId });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (result?.workId === approveWorkId && Array.isArray(result?.xhs?.cards)) {
            if (observeEditTurn) finalText = `ELECTRON-R41-EDIT=${result.xhs.approval}:r${result.xhs.revision}`;
            else call = toolCall("call_edit_request", "work_edit_body_request", { workId: approveWorkId, edition: "xhs", revision: result.xhs.revision, text: "修改后的故事正文：少一点噪音，多一点真实的呼吸。" });
          } else if (result?.status === "confirmation_required" && result.kind === "work.edit") {
            finalText = "ELECTRON-R41-EDIT-PENDING；等待用户在左栏确认。";
          } else finalText = "ELECTRON-R41-INVALID-TOOL-RESULT";
        }
      } else if (approveTurn || observeApproveTurn) {
        if (lastRole !== "tool") {
          call = approveWorkId
            ? toolCall("call_approve_cards", "work_cards_list", { workId: approveWorkId })
            : toolCall("call_approve_works", "works_list_recent", { limit: 5 });
        } else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (Array.isArray(result?.works)) {
            const target = result.works.find((row) => row.xhs?.title === workA);
            approveWorkId = target?.id ?? null;
            call = approveWorkId ? toolCall("call_approve_cards", "work_cards_list", { workId: approveWorkId }) : null;
            if (!call) finalText = "ELECTRON-R40-WORK-MISSING";
          } else if (result?.workId === approveWorkId && Array.isArray(result?.xhs?.cards)) {
            if (observeApproveTurn) finalText = `ELECTRON-R40-APPROVAL=${result.xhs.approval}:r${result.xhs.revision}`;
            else call = toolCall("call_approve_request", "work_approve_request", { workId: approveWorkId, edition: "xhs", revision: result.xhs.revision });
          } else if (result?.status === "confirmation_required" && result.kind === "work.approve") {
            finalText = "ELECTRON-R40-APPROVE-PENDING；等待用户在左栏确认。";
          } else finalText = "ELECTRON-R40-INVALID-TOOL-RESULT";
        }
      } else if (reorderTurn || observeReorderTurn) {
        if (lastRole !== "tool") {
          call = reorderWorkId
            ? toolCall("call_reorder_cards", "work_cards_list", { workId: reorderWorkId })
            : toolCall("call_reorder_works", "works_list_recent", { limit: 5 });
        } else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (Array.isArray(result?.works)) {
            const target = result.works.find((row) => row.xhs?.title === workA);
            reorderWorkId = target?.id ?? null;
            call = reorderWorkId ? toolCall("call_reorder_cards", "work_cards_list", { workId: reorderWorkId }) : null;
            if (!call) finalText = "ELECTRON-R33-WORK-MISSING";
          } else if (result?.workId === reorderWorkId && Array.isArray(result?.xhs?.cards)) {
            const order = result.xhs.cards.map((card) => card.title).join(">");
            if (observeReorderTurn) finalText = `ELECTRON-R33-ORDER=${order}`;
            else {
              const target = result.xhs.cards.find((card) => card.title === "压低地平线");
              call = target ? toolCall("call_reorder_apply_request", "work_reorder_request", { workId: reorderWorkId, edition: "xhs", cardId: target.id, delta: -1 }) : null;
              if (!call) finalText = "ELECTRON-R33-CARD-MISSING";
            }
          } else if (result?.status === "confirmation_required" && result.kind === "work.reorder") {
            finalText = "ELECTRON-R33-REORDER-PENDING；等待用户在左栏确认。";
          } else finalText = "ELECTRON-R33-INVALID-TOOL-RESULT";
        }
      } else if (latestUserText.includes("CREATE_DELEGATE_R38")) {
        if (lastRole !== "tool") {
          call = toolCall("call_create_delegate", "delegate_create_request", { draftId: "隔离委托甲-R38", platform: "xiaohongshu" });
        } else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (result?.status === "confirmation_required" && result.kind === "delegate.create") finalText = "ELECTRON-R38-CREATE-PENDING；等待用户确认。";
          else finalText = "ELECTRON-R38-INVALID-CREATE-RESULT";
        }
      } else if (latestUserText.includes("CREATE_OBSERVE_R38")) {
        if (lastRole !== "tool") call = toolCall("call_create_observe", "delegates_list", { limit: 10 });
        else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          const target = result?.delegates?.find((row) => row.draftId === "隔离委托甲-R38");
          finalText = `ELECTRON-R38-CREATE-STATE=${target?.status ?? "MISSING"}`;
        }
      } else if (cancelScheduleTurn || observeScheduleTurn) {
        if (lastRole !== "tool") {
          call = toolCall("call_schedule_discover", "schedule_list", { limit: 10 });
        } else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          if (result?.status === "confirmation_required") {
            finalText = "ELECTRON-R32-CANCEL-PENDING；等待用户在左栏确认。";
          } else if (Array.isArray(result?.schedule)) {
            const target = result.schedule.find((row) => row.draftId === "隔离排期甲-R32");
            if (observeScheduleTurn) finalText = `ELECTRON-R32-SCHEDULE-COUNT=${result.schedule.length}`;
            else if (target) call = toolCall("call_schedule_cancel", "task_cancel_request", { id: target.id });
            else finalText = "ELECTRON-R32-SCHEDULE-MISSING";
          } else finalText = "ELECTRON-R32-INVALID-SCHEDULE-RESULT";
        }
      } else if (pauseTurn || revokeTurn || observeTurn || resumeTurn || observeResumeTurn) {
        if (lastRole !== "tool") {
          call = toolCall("call_pause_discover", "delegates_list", { limit: 5 });
        } else {
          let result = null;
          try { result = JSON.parse(latestToolText); } catch { result = null; }
          const r35 = latestUserText.includes("_R35");
          const targetDraft = r35 ? "隔离委托甲-R35" : "隔离委托甲-R30";
          const target = Array.isArray(result?.delegates) ? result.delegates.find((row) => row.draftId === targetDraft) : null;
          if (result?.status === "confirmation_required") {
            finalText = result.kind === "delegate.revoke"
              ? "ELECTRON-R31-REVOKE-PENDING；等待用户在左栏确认。"
              : result.kind === "delegate.resume"
                ? "ELECTRON-R35-RESUME-PENDING；等待用户在左栏确认。"
                : r35 ? "ELECTRON-R35-PAUSE-PENDING；等待用户在左栏确认。" : "ELECTRON-R30-PAUSE-PENDING；等待用户在左栏确认。";
          } else if (observeResumeTurn) {
            finalText = `ELECTRON-R35-RESUME-STATE=${target?.status ?? "MISSING"}`;
          } else if (resumeTurn && target?.status === "paused") {
            call = toolCall("call_resume_request", "delegate_resume_request", { id: target.id });
          } else if (observeTurn) {
            finalText = `ELECTRON-R30-PAUSE-STATE=${target?.status ?? "MISSING"}`;
          } else if (revokeTurn && target?.status === "paused") {
            call = toolCall("call_revoke_request", "delegate_revoke_request", { id: target.id });
          } else if (target?.status === "active") {
            call = toolCall("call_pause_request", "delegate_pause_request", { id: target.id });
          } else {
            finalText = `ELECTRON-R30-PAUSE-NOT-AVAILABLE=${target?.status ?? "MISSING"}`;
          }
        }
      } else {
        const delegateCall = latestUserText.includes("DELEGATES_R26");
        call = delegateCall
          ? toolCall("call_electron_delegates_1", "delegates_list", { limit: 5 })
          : toolCall("call_electron_works_1", "works_list_recent", { limit: 5 });
        if (lastRole === "tool") {
          call = null;
          finalText = latestToolText.includes('"delegates"')
            ? `ELECTRON-R26-委托摘要；delegates_seen=true；delegates_account=${classify(latestToolText)}`
            : latestToolText.includes('"works"')
            ? afterCancelSeen
              ? `ELECTRON-R39-AFTER-CANCEL；新运行时继续聊天；works_seen=true；works_account=${classify(latestToolText)}`
              : `ELECTRON-R25-中文回复\n第二行保持换行；works_seen=true；works_account=${classify(latestToolText)}`
              : "ELECTRON-MISSING-TOOL-RESULT";
        }
      }
      const responseChunks = call
        ? [delta({ role: "assistant", tool_calls: [call] }, null), delta({}, "tool_calls")]
        : [delta({ role: "assistant", content: finalText ?? "ELECTRON-MISSING-RESULT" }, null), delta({}, "stop")];
      response.end(responseChunks.join("") + `data: ${JSON.stringify({ id: "electron-fixture", choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port, requests, legacyRequests: () => legacyRuntimeRequests,
    backgroundDshRequests: () => backgroundDshRequests,
    heldSocketClosed: () => heldSocketClosed,
    close: () => new Promise((resolve) => { server.close(resolve); }),
  };
}

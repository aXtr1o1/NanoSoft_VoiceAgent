import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { userId, agentId, conversationId, transcript, collectedData } = body;
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

    const date = new Date().toLocaleString();

    // ── Folder 1: transcripts ──
    const transcriptsDir = path.join(process.cwd(), "logs", "transcripts");
    if (!fs.existsSync(transcriptsDir)) fs.mkdirSync(transcriptsDir, { recursive: true });

    const transcriptFile = `${conversationId}_transcript.txt`;
    const transcriptContent = `
CONVERSATION TRANSCRIPT
=======================
Agent ID   : ${agentId}
Session ID : ${conversationId}
Date       : ${date}
=======================

${transcript}

=======================
END OF TRANSCRIPT
    `.trim();

    fs.writeFileSync(path.join(transcriptsDir, transcriptFile), transcriptContent, "utf8");

    // ── Folder 2: collected_data ──
    const collectedDir = path.join(process.cwd(), "logs", "collected_data");
    if (!fs.existsSync(collectedDir)) fs.mkdirSync(collectedDir, { recursive: true });

    const dataFile = `${conversationId}_data.txt`;
    const dataContent = `
COLLECTED INFORMATION
=======================
Agent ID   : ${agentId}
Session ID : ${conversationId}
Date       : ${date}
=======================

${collectedData || "No data collected"}

=======================
END OF RECORD
    `.trim();

    fs.writeFileSync(path.join(collectedDir, dataFile), dataContent, "utf8");

    // Persist into backend conversation table using user_id + conversation_id.
    if (!userId || !agentId || !conversationId) {
      return NextResponse.json(
        {
          success: false,
          message: "Missing userId, agentId, or conversationId",
          transcriptFile,
          dataFile,
        },
        { status: 400 }
      );
    }

    // Frontend agentId is ElevenLabs id; map it to internal DB agent UUID first.
    const agentsRes = await fetch(
      `${backendUrl}/agents?user_id=${encodeURIComponent(userId)}`,
      {
        headers: {
          "Content-Type": "application/json",
          "user-id": userId,
        },
      }
    );

    if (!agentsRes.ok) {
      const errorText = await agentsRes.text();
      return NextResponse.json(
        {
          success: false,
          message: `Failed to fetch agents: ${errorText}`,
          transcriptFile,
          dataFile,
        },
        { status: 502 }
      );
    }

    const agents = await agentsRes.json();
    type AgentRecord = { id?: string; elevenlabs_agent_id?: string };
    const matchedAgent = Array.isArray(agents)
      ? (agents as AgentRecord[]).find((a) => a?.elevenlabs_agent_id === agentId)
      : null;

    if (!matchedAgent?.id) {
      return NextResponse.json(
        {
          success: false,
          message: "No matching internal agent found for this ElevenLabs agent.",
          transcriptFile,
          dataFile,
        },
        { status: 404 }
      );
    }

    const saveRes = await fetch(`${backendUrl}/conversations/save`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "user-id": userId,
      },
      body: JSON.stringify({
        user_id: userId,
        agent_id: matchedAgent.id,
        elevenlabs_conversation_id: conversationId,
      }),
    });

    if (!saveRes.ok) {
      const errorText = await saveRes.text();
      if (saveRes.status === 400 && errorText.toLowerCase().includes("already saved")) {
        return NextResponse.json({ success: true, transcriptFile, dataFile, alreadySaved: true });
      }

      // File artifacts are already persisted above. For DB-only failures,
      // return partial success so frontend doesn't treat it as total failure.
      if (errorText.toLowerCase().includes("internal server error")) {
        return NextResponse.json({
          success: true,
          partialSaved: true,
          message: "Conversation files saved, but DB persistence failed.",
          transcriptFile,
          dataFile,
        });
      }

      return NextResponse.json(
        {
          success: false,
          message: `Failed to save conversation in DB: ${errorText}`,
          transcriptFile,
          dataFile,
        },
        { status: 502 }
      );
    }

    const savedConversation = await saveRes.json();

    return NextResponse.json({ success: true, transcriptFile, dataFile, conversation: savedConversation });
    
  } catch (e) {
    return NextResponse.json({ success: false, error: String(e) }, { status: 500 });
  }
}
import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { agentId, conversationId, transcript, collectedData } = body;

    const timestamp = Date.now();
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

    return NextResponse.json({ success: true, transcriptFile, dataFile });
    
  } catch (e) {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  ResumeRepository,
  type ResumeRepositoryOptions
} from "@magic-resume/core";
import { ResumeService } from "./service";
import { registerTools } from "./tools";

export const MCP_SERVER_VERSION = "2.5.0";

export const createMagicResumeServer = (
  options: ResumeRepositoryOptions = {}
) => {
  const repository = new ResumeRepository(options);
  const service = new ResumeService(repository);
  const server = new McpServer(
    { name: "magic-resume", version: MCP_SERVER_VERSION },
    {
      instructions:
        "Local resume workspace for Magic Resume. Use list_resumes/get_resume to inspect existing content, import_resume_json when the user supplies a native Magic Resume JSON export (it preserves the profile photo and certificate images on disk), create_resume for a new blank document, and update_resume with the latest revision to write structured resume content. To tailor an existing resume to a job description or job platform, call create_resume_variant with the source resume ID, target role and JD, then update only the new resume so the candidate's original, photo and certificates stay intact. After tailoring, you may use your own model to produce a job match assessment, greeting, follow-up and self-introduction from verified facts, then save them with export_job_application_kit (optionally linking the tailored resume ID); the user can import the resulting JSON into the app's application board. Write only facts supplied or verified by the user; never invent employers, dates, metrics or contact details. Preserve existing item IDs and unrelated content. The connected Agent performs all reasoning and writing; this server never calls a model and does not need provider API keys. PDF/JPG export and final page-count checks happen in the desktop app."
    }
  );
  registerTools(server, service);
  return { server, repository, service };
};

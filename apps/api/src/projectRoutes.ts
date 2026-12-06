import type { FastifyInstance } from "fastify";
import { formatThingsFile, LIFE_SPHERE_IDS, PROJECT_STEP_TITLE_MAX, READY_WHEN_MAX, THINGS_FILENAME } from "@levex/domain";
import {
  GoalLimitReached,
  PlaceLocked,
  ProjectRejected,
  addProjectStep,
  createProject,
  deleteProject,
  finishProject,
  listGoals,
  listProjects,
  removeProjectStep,
  renameProjectStep,
  startProjectStep,
  updateProject,
  type NewProjectInput,
} from "./store.js";

/** Same file the browser writes. Never includes a nickname. */
export const EXPORT_FILENAME = THINGS_FILENAME;

const stepBody = {
  type: "object",
  additionalProperties: false,
  required: ["title"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 200 },
  },
} as const;

function sendError(err: unknown, reply: { code: (status: number) => { send: (body: unknown) => unknown } }): unknown {
  if (err instanceof ProjectRejected) return reply.code(err.statusCode).send({ error: err.message });
  if (err instanceof PlaceLocked) return reply.code(400).send({ error: err.message });
  if (err instanceof GoalLimitReached) return reply.code(409).send({ error: err.message });
  throw err;
}

export function registerProjectRoutes(app: FastifyInstance): void {
  app.get("/projects", async () => listProjects());

  // Registered before /projects/:id so "export" is not read as an id.
  app.get("/projects/export", async (_req, reply) => {
    const body = formatThingsFile(listProjects(), listGoals());
    return reply
      .header("content-disposition", `attachment; filename="${EXPORT_FILENAME}"`)
      .header("cache-control", "no-store")
      .type("text/plain; charset=utf-8")
      .send(body);
  });

  app.post("/projects", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["title", "steps"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 200 },
          idea: { type: "string", maxLength: 400 },
          sphere: { type: "string", enum: [...LIFE_SPHERE_IDS] },
          steps: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: stepBody,
          },
          readyWhen: {
            type: "array",
            maxItems: READY_WHEN_MAX,
            items: { type: "string", minLength: 1, maxLength: PROJECT_STEP_TITLE_MAX },
          },
          criteriaMet: { type: "array", maxItems: READY_WHEN_MAX, items: { type: "boolean" } },
          frameId: { type: "string", minLength: 1, maxLength: 80 },
        },
      },
    },
  }, async (req, reply) => {
    try {
      const project = createProject(req.body as NewProjectInput);
      return reply.code(201).send(project);
    } catch (err) {
      return sendError(err, reply);
    }
  });

  app.patch<{ Params: { id: string } }>("/projects/:id", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string", minLength: 1, maxLength: 200 },
          idea: { type: "string", maxLength: 400 },
          status: { type: "string", enum: ["active", "parked"] },
          criteriaMet: { type: "array", maxItems: READY_WHEN_MAX, items: { type: "boolean" } },
        },
      },
    },
  }, async (req, reply) => {
    try {
      const project = updateProject(req.params.id, req.body as { title?: string; idea?: string; status?: "active" | "parked"; criteriaMet?: boolean[] });
      if (!project) return reply.code(404).send({ error: "Проект не найден" });
      return project;
    } catch (err) {
      return sendError(err, reply);
    }
  });

  app.post<{ Params: { id: string } }>("/projects/:id/steps", { schema: { body: stepBody } }, async (req, reply) => {
    try {
      const project = addProjectStep(req.params.id, (req.body as { title: string }).title);
      if (!project) return reply.code(404).send({ error: "Проект не найден" });
      return reply.code(201).send(project);
    } catch (err) {
      return sendError(err, reply);
    }
  });

  app.patch<{ Params: { id: string; stepId: string } }>("/projects/:id/steps/:stepId", { schema: { body: stepBody } }, async (req, reply) => {
    try {
      const project = renameProjectStep(req.params.id, req.params.stepId, (req.body as { title: string }).title);
      if (!project) return reply.code(404).send({ error: "Проект не найден" });
      return project;
    } catch (err) {
      return sendError(err, reply);
    }
  });

  app.delete<{ Params: { id: string; stepId: string } }>("/projects/:id/steps/:stepId", async (req, reply) => {
    try {
      const project = removeProjectStep(req.params.id, req.params.stepId);
      if (!project) return reply.code(404).send({ error: "Проект не найден" });
      return project;
    } catch (err) {
      return sendError(err, reply);
    }
  });

  app.post<{ Params: { id: string; stepId: string } }>("/projects/:id/steps/:stepId/start", async (req, reply) => {
    try {
      const started = startProjectStep(req.params.id, req.params.stepId);
      if (!started) return reply.code(404).send({ error: "Проект не найден" });
      return reply.code(201).send(started);
    } catch (err) {
      return sendError(err, reply);
    }
  });

  app.post<{ Params: { id: string } }>("/projects/:id/finish", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["resultNote"],
        properties: {
          resultNote: { type: "string", minLength: 0, maxLength: 200 },
          criteriaMet: { type: "array", maxItems: READY_WHEN_MAX, items: { type: "boolean" } },
        },
      },
    },
  }, async (req, reply) => {
    try {
      const project = finishProject(req.params.id, req.body as { resultNote: string; criteriaMet?: boolean[] });
      if (!project) return reply.code(404).send({ error: "Проект не найден" });
      return project;
    } catch (err) {
      return sendError(err, reply);
    }
  });

  app.delete<{ Params: { id: string } }>("/projects/:id", async (req, reply) => {
    if (!deleteProject(req.params.id)) return reply.code(404).send({ error: "Проект не найден" });
    return reply.code(204).send();
  });
}

import { createServerFn } from "@tanstack/react-start";

import { fetchHealth } from "./fetch-health";

export const getHealth = createServerFn({ method: "GET" }).handler(() =>
	fetchHealth(process.env.BACKEND_URL ?? "http://127.0.0.1:8081"),
);

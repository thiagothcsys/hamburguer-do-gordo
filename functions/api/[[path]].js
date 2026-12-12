import { handle } from "../_lib/core.js";

export const onRequest = ({ request, env }) => handle(request, env);

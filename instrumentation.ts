// Next's server instrumentation file. Only forwards uncaught request errors to the report
// sink the Worker entry installs; with reporting off there is no sink and this does nothing.
import { reportRequestError } from "@/lib/observability/report";

export function onRequestError(
  error: unknown,
  request: { method?: string },
  context: { routePath?: string; routeType?: string },
) {
  reportRequestError(error, request, context);
}

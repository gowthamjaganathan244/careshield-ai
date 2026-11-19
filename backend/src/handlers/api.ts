/** AWS Lambda entrypoint for the HTTP API (API Gateway HTTP API, payload v2, Cognito JWT authorizer). */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { createAppFromEnv, type App } from "../app";

let app: Promise<App> | undefined;

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  app ??= createAppFromEnv(); // initialised once per execution environment
  return (await app).handle(event);
}

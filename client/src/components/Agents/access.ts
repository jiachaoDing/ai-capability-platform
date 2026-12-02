export function isAgentUnavailableError(error: unknown): boolean {
  if (
    error == null ||
    typeof error !== 'object' ||
    !('response' in error) ||
    error.response == null ||
    typeof error.response !== 'object' ||
    !('status' in error.response)
  ) {
    return false;
  }
  return error.response.status === 403 || error.response.status === 404;
}

// Runtime tripwire (review P1-11). The mocks must never run inside a deployed function or any non-dev context,
// even if a computed dynamic import slipped past the static scanner.
export function assertDevOnly(env = process.env) {
  if (env.AWS_LAMBDA_FUNCTION_NAME) throw new Error("tests/mocks refused to load: AWS_LAMBDA_FUNCTION_NAME is set (deployed function)");
  if (env.CONTEXT && env.CONTEXT !== "dev") throw new Error(`tests/mocks refused to load: CONTEXT=${env.CONTEXT} is not dev`);
}
assertDevOnly();

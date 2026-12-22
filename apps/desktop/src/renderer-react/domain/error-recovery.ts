export type ErrorRecoveryAction = {
  label: string;
  drawer: "tools" | "api";
};

export function getErrorRecoveryAction(error: string): ErrorRecoveryAction | null {
  if (!error) return null;
  if (error.includes("联网检索") || error.includes("搜索密钥")) {
    return { label: "前往开启联网检索", drawer: "tools" };
  }
  if (error.includes("配置模型") || error.includes("API 与密钥") || error.includes("密钥")) {
    return { label: "前往配置模型 API", drawer: "api" };
  }
  return null;
}

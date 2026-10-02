import { error } from "./validators";
import { ToolContext, ToolDefinition, ToolHandler } from "./types";

export class RegistroDeTools {
  private tools = new Map<string, ToolHandler>();

  constructor(tools: ToolHandler[] = []) {
    this.registrar(...tools);
  }

  registrar(...tools: ToolHandler[]): this {
    for (const tool of tools) {
      const nombre = tool.definition.function.name;
      if (this.tools.has(nombre)) {
        throw new Error(`Tool duplicada: ${nombre}`);
      }
      this.tools.set(nombre, tool);
    }
    return this;
  }

  obtener(nombre: string): ToolHandler | undefined {
    return this.tools.get(nombre);
  }

  definiciones(): ToolDefinition[] {
    return [...this.tools.values()].map((t) => t.definition);
  }

  nombres(): string[] {
    return [...this.tools.keys()];
  }

  async ejecutar(
    nombre: string,
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const tool = this.tools.get(nombre);
    if (!tool) return error(`Tool desconocida: ${nombre}`);
    return tool.execute(args, ctx);
  }
}

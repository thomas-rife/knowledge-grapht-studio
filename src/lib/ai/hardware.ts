import "server-only";
import { totalmem, cpus, platform, arch } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readdir, readFile } from "node:fs/promises";
import type { GPUInfo, LocalHardware } from "./shared";
const execute = promisify(execFile);
const gib = 1024 ** 3;
function numeric(value: unknown): number | undefined {
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    (typeof value === "string" && !value.trim())
  )
    return undefined;
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : undefined;
}
function vendorFor(name: string): GPUInfo["vendor"] {
  return /apple/i.test(name)
    ? "apple"
    : /nvidia/i.test(name)
      ? "nvidia"
      : /amd|radeon/i.test(name)
        ? "amd"
        : /intel/i.test(name)
          ? "intel"
          : "unknown";
}
export function parseNvidiaGPUs(output: string): GPUInfo[] {
  return output
    .trim()
    .split("\n")
    .flatMap((line): GPUInfo[] => {
      const fields = line.split(",").map((field) => field.trim());
      if (fields.length !== 4 || !fields[0]) return [];
      const total = numeric(fields[1]),
        free = numeric(fields[2]),
        utilization = numeric(fields[3]);
      return [
        {
          name: fields[0].slice(0, 150),
          vendor: "nvidia",
          memoryKind: "dedicated",
          source: "nvidia-smi",
          ...(total !== undefined ? { memoryGB: total / 1024 } : {}),
          ...(free !== undefined && total !== undefined && free <= total
            ? { freeMemoryGB: free / 1024 }
            : {}),
          ...(utilization !== undefined && utilization <= 100
            ? { utilizationPercent: utilization }
            : {}),
        },
      ];
    })
    .slice(0, 16);
}
export function parseMacGPUs(data: unknown, memoryGB: number): GPUInfo[] {
  if (!data || typeof data !== "object") return [];
  const devices = (data as { SPDisplaysDataType?: unknown }).SPDisplaysDataType;
  if (!Array.isArray(devices)) return [];
  return devices
    .flatMap((device): GPUInfo[] => {
      if (!device || typeof device.sppci_model !== "string") return [];
      const name = device.sppci_model.slice(0, 150),
        vendor = vendorFor(name);
      if (vendor === "apple")
        return [
          {
            name,
            vendor,
            memoryKind: "unified",
            memoryGB,
            source: "system-profiler",
          },
        ];
      const match =
        typeof device.spdisplays_vram === "string"
          ? device.spdisplays_vram.match(/([\d.]+)\s*(GB|MB)/i)
          : null;
      return [
        {
          name,
          vendor,
          memoryKind: match ? "dedicated" : "unknown",
          source: "system-profiler",
          ...(match
            ? {
                memoryGB:
                  Number(match[1]) /
                  (match[2].toUpperCase() === "MB" ? 1024 : 1),
              }
            : {}),
        },
      ];
    })
    .slice(0, 16);
}
async function nvidiaGPUs() {
  try {
    const { stdout } = await execute(
      "nvidia-smi",
      [
        "--query-gpu=name,memory.total,memory.free,utilization.gpu",
        "--format=csv,noheader,nounits",
      ],
      { timeout: 3500, maxBuffer: 128 * 1024, windowsHide: true },
    );
    return parseNvidiaGPUs(stdout);
  } catch {
    return [];
  }
}
async function macGPUs(memoryGB: number) {
  try {
    const { stdout } = await execute(
      "/usr/sbin/system_profiler",
      ["SPDisplaysDataType", "-json"],
      { timeout: 4000, maxBuffer: 1024 * 1024 },
    );
    // Return only GPU metrics; display identifiers and serial numbers are discarded.
    return parseMacGPUs(JSON.parse(stdout), memoryGB);
  } catch {
    return [];
  }
}
async function windowsGPUs(): Promise<GPUInfo[]> {
  try {
    const { stdout } = await execute(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_VideoController | Select-Object Name | ConvertTo-Json -Compress",
      ],
      { timeout: 4000, maxBuffer: 128 * 1024, windowsHide: true },
    );
    const data = JSON.parse(stdout);
    return (Array.isArray(data) ? data : [data])
      .filter((item) => typeof item?.Name === "string")
      .slice(0, 16)
      .map((item) => ({
        name: item.Name.slice(0, 150),
        vendor: vendorFor(item.Name),
        memoryKind: "unknown",
        source: "windows-cim",
      }));
    // WMI AdapterRAM can truncate large VRAM values, so it is intentionally unused.
  } catch {
    return [];
  }
}
async function linuxGPUs(): Promise<GPUInfo[]> {
  const read = async (file: string) =>
    readFile(file, "utf8")
      .then((value) => value.trim())
      .catch(() => "");
  try {
    const cards = (await readdir("/sys/class/drm"))
      .filter((name) => /^card\d+$/.test(name))
      .slice(0, 16);
    const devices = await Promise.all(
      cards.map(async (card): Promise<GPUInfo | null> => {
        const base = `/sys/class/drm/${card}/device`;
        const [vendor, name, total, used, busy] = await Promise.all(
          [
            "vendor",
            "product_name",
            "mem_info_vram_total",
            "mem_info_vram_used",
            "gpu_busy_percent",
          ].map((file) => read(`${base}/${file}`)),
        );
        if (!vendor || vendor === "0x10de") return null; // NVIDIA has richer metrics above.
        const family =
          vendor === "0x1002"
            ? "amd"
            : vendor === "0x8086"
              ? "intel"
              : "unknown";
        const memory = numeric(total),
          allocated = numeric(used),
          utilization = numeric(busy);
        return {
          name:
            name ||
            `${family === "amd" ? "AMD" : family === "intel" ? "Intel" : "Graphics"} GPU`,
          vendor: family,
          memoryKind: memory ? "dedicated" : "unknown",
          source: "linux-sysfs",
          ...(memory ? { memoryGB: memory / gib } : {}),
          ...(memory && allocated !== undefined && allocated <= memory
            ? { freeMemoryGB: (memory - allocated) / gib }
            : {}),
          ...(utilization !== undefined && utilization <= 100
            ? { utilizationPercent: utilization }
            : {}),
        };
      }),
    );
    return devices.filter((item): item is GPUInfo => item !== null);
  } catch {
    return [];
  }
}
export async function detectLocalHardware(): Promise<LocalHardware> {
  const hardware: LocalHardware = {
    platform: platform(),
    arch: arch(),
    memoryGB: Math.round(totalmem() / gib),
    cores: cpus().length,
    gpus: [],
  };
  if (hardware.platform === "darwin")
    hardware.gpus = await macGPUs(hardware.memoryGB);
  else {
    const [nvidia, other] = await Promise.all([
      nvidiaGPUs(),
      hardware.platform === "win32"
        ? windowsGPUs()
        : hardware.platform === "linux"
          ? linuxGPUs()
          : Promise.resolve([]),
    ]);
    hardware.gpus = [
      ...nvidia,
      ...other.filter(
        (device) => !nvidia.some((candidate) => candidate.name === device.name),
      ),
    ].slice(0, 16);
  }
  return hardware;
}

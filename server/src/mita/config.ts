import type { ClientRecord, PortBinding, PresetRecord } from '../db/types.js';

export function isClientActive(client: ClientRecord, nowMs = Date.now()): boolean {
  if (!client.enabled) return false;
  if (client.expiresAt) {
    const exp = Date.parse(client.expiresAt);
    if (!Number.isNaN(exp) && exp <= nowMs) return false;
  }
  return true;
}

/**
 * Generates the official `mita` server JSON configuration for a preset.
 * Schema matches enfein/mieru servercfg protobuf JSON format.
 */
export function buildServerConfig(preset: PresetRecord, clients: ClientRecord[]): Record<string, unknown> {
  const activeClients = clients.filter((c) => isClientActive(c));
  const users = activeClients.map((c) => {
    const entry: Record<string, unknown> = {
      name: c.username,
      password: c.password,
    };
    if (c.quotas.length > 0) {
      entry.quotas = c.quotas.map((q) => ({
        days: q.days,
        megabytes: q.megabytes,
      }));
    }
    return entry;
  });

  const config: Record<string, unknown> = {
    portBindings: preset.portBindings.map((b) =>
      b.portRange ? { portRange: b.portRange, protocol: b.protocol } : { port: b.port, protocol: b.protocol },
    ),
    users,
    loggingLevel: preset.loggingLevel,
    mtu: preset.mtu,
    dns: {
      dualStack: preset.dualStack,
    },
  };

  if (preset.trafficPattern && Object.keys(preset.trafficPattern).length > 0) {
    config.trafficPattern = preset.trafficPattern;
  }

  return config;
}

/**
 * Structural fingerprint that triggers a full restart of `mita` when changed
 * (listeners, MTU, trafficPattern, DNS). Users & loggingLevel support hot `mita reload`.
 */
export function serverRestartFingerprint(preset: PresetRecord): string {
  return JSON.stringify({
    enabled: preset.enabled,
    portBindings: preset.portBindings,
    mtu: preset.mtu,
    dualStack: preset.dualStack,
    trafficPattern: preset.trafficPattern,
  });
}

export function serverFullFingerprint(preset: PresetRecord, clients: ClientRecord[]): string {
  return JSON.stringify(buildServerConfig(preset, clients));
}

function isIpv4OrIpv6(host: string): boolean {
  const trimmed = host.trim();
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(trimmed)) return true;
  if (trimmed.includes(':') && !trimmed.includes(' ')) return true;
  return false;
}

/**
 * Generates the official `mieru` client JSON config ready for `mieru apply config <file>`.
 */
export function buildClientJsonConfig(
  preset: PresetRecord,
  client: ClientRecord,
  publicHost: string,
): Record<string, unknown> {
  const serverEndpoint: Record<string, unknown> = {
    portBindings: preset.portBindings.map((b) =>
      b.portRange ? { portRange: b.portRange, protocol: b.protocol } : { port: b.port, protocol: b.protocol },
    ),
  };
  if (isIpv4OrIpv6(publicHost)) {
    serverEndpoint.ipAddress = publicHost.replace(/^\[|\]$/g, '');
  } else {
    serverEndpoint.domainName = publicHost;
  }

  const profile: Record<string, unknown> = {
    profileName: `${preset.name}-${client.name}`.replace(/[^a-zA-Z0-9._-]/g, '_'),
    user: {
      name: client.username,
      password: client.password,
    },
    servers: [serverEndpoint],
    mtu: preset.mtu,
    multiplexing: {
      level: preset.multiplexing,
    },
    handshakeMode: preset.handshakeMode,
  };

  if (preset.trafficPattern && Object.keys(preset.trafficPattern).length > 0) {
    profile.trafficPattern = preset.trafficPattern;
  }

  return {
    profiles: [profile],
    activeProfile: profile.profileName,
    rpcPort: preset.clientRpcPort,
    socks5Port: preset.clientSocks5Port,
    httpProxyPort: preset.clientHttpProxyPort,
    loggingLevel: 'INFO',
    socks5ListenLAN: false,
    httpProxyListenLAN: false,
  };
}

/**
 * Generates an official human-readable simple share link (`mierus://`)
 * compatible with Karing, Exclave, husi + mieru plugin, awg-manager, and `mieru explain config`.
 */
export function buildMierusLink(
  preset: PresetRecord,
  client: ClientRecord,
  publicHost: string,
  trafficPatternEncoded?: string | null,
): string {
  const hostPart = publicHost.includes(':') && !publicHost.startsWith('[') ? `[${publicHost}]` : publicHost;
  const userEnc = encodeURIComponent(client.username);
  const passEnc = encodeURIComponent(client.password);

  const params = new URLSearchParams();
  params.set('profile', `${preset.name}-${client.name}`);
  params.set('mtu', String(preset.mtu));
  params.set('multiplexing', preset.multiplexing);
  params.set('handshake-mode', preset.handshakeMode);

  for (const b of preset.portBindings) {
    params.append('port', bindingPortValue(b));
    params.append('protocol', b.protocol);
  }

  if (trafficPatternEncoded) {
    params.set('traffic-pattern', trafficPatternEncoded);
  }

  return `mierus://${userEnc}:${passEnc}@${hostPart}?${params.toString()}`;
}

function bindingPortValue(b: PortBinding): string {
  if (b.portRange) return b.portRange.trim();
  return String(b.port ?? 2012);
}

/**
 * Generates Mihomo (Clash Meta) proxy YAML snippet(s) for this client.
 * Note: Mihomo accepts one `port` or `port-range` + `transport` per proxy node,
 * so multi-binding presets produce one node per binding.
 */
export function buildMihomoYaml(
  preset: PresetRecord,
  client: ClientRecord,
  publicHost: string,
  trafficPatternEncoded?: string | null,
): string {
  const safeYaml = (val: string) => JSON.stringify(val);
  const lines: string[] = ['proxies:'];

  preset.portBindings.forEach((b, idx) => {
    const suffix = preset.portBindings.length > 1 ? `-${b.protocol}-${idx + 1}` : '';
    const nodeName = `Deimos-${preset.name}-${client.name}${suffix}`;
    lines.push(`  - name: ${safeYaml(nodeName)}`);
    lines.push(`    type: mieru`);
    lines.push(`    server: ${safeYaml(publicHost)}`);
    if (b.portRange) {
      lines.push(`    port-range: ${b.portRange}`);
    } else {
      lines.push(`    port: ${b.port}`);
    }
    lines.push(`    transport: ${b.protocol}`);
    lines.push(`    udp: true`);
    lines.push(`    username: ${safeYaml(client.username)}`);
    lines.push(`    password: ${safeYaml(client.password)}`);
    lines.push(`    multiplexing: ${preset.multiplexing}`);
    lines.push(`    handshake-mode: ${preset.handshakeMode}`);
    if (trafficPatternEncoded) {
      lines.push(`    traffic-pattern: ${safeYaml(trafficPatternEncoded)}`);
    }
  });

  return lines.join('\n') + '\n';
}

function sanitizeTagPart(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'deimos';
}

/**
 * Generates sing-box / awg-manager native `mieru` outbounds JSON.
 * Groups bindings by transport (TCP/UDP) matching awg-manager's assembleMieruOutbound().
 */
export function buildSingboxOutbounds(
  preset: PresetRecord,
  client: ClientRecord,
  publicHost: string,
  trafficPatternEncoded?: string | null,
): Record<string, unknown>[] {
  const grouped: Record<'TCP' | 'UDP', PortBinding[]> = { TCP: [], UDP: [] };
  for (const b of preset.portBindings) {
    grouped[b.protocol].push(b);
  }

  const outbounds: Record<string, unknown>[] = [];
  for (const transport of ['TCP', 'UDP'] as const) {
    const bindings = grouped[transport];
    if (bindings.length === 0) continue;

    let serverPort: number | undefined;
    const serverPorts: string[] = [];

    for (const b of bindings) {
      if (b.port && !b.portRange && serverPort === undefined) {
        serverPort = b.port;
      } else {
        serverPorts.push(bindingPortValue(b));
      }
    }

    const tag = `mieru-${sanitizeTagPart(preset.name)}-${sanitizeTagPart(client.name)}-${transport.toLowerCase()}`;
    const ob: Record<string, unknown> = {
      type: 'mieru',
      tag,
      server: publicHost,
      transport,
      username: client.username,
      password: client.password,
      multiplexing: preset.multiplexing,
    };
    if (serverPort !== undefined) {
      ob.server_port = serverPort;
    }
    if (serverPorts.length > 0) {
      ob.server_ports = serverPorts;
    }
    if (trafficPatternEncoded) {
      ob.traffic_pattern = trafficPatternEncoded;
    }
    outbounds.push(ob);
  }

  return outbounds;
}

export function formatPortSummary(bindings: PortBinding[]): string {
  return bindings
    .map((b) => `${b.protocol} ${b.portRange || b.port}`)
    .join(', ');
}

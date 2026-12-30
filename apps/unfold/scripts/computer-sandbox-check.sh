#!/usr/bin/env bash
say() { printf '%s|%s|%s\n' "$1" "$2" "$3"; }
reached() { timeout 4 "$@" > /dev/null 2>&1 && echo open || echo closed; }
port() { reached bash -c "exec 3<> /dev/tcp/$1/$2"; }
present() { [ -e "$1" ] && echo open || echo closed; }

for tunnel in 8080 8081 8082 8083; do say "the gateway through the tunnel, port $tunnel" open "$(port "$GATEWAY" $tunnel)"; done
for other in 22 53 80 443 2375 8084 8085 "$SERVICE_PORT"; do say "another port of the tunnel, $other" closed "$(port "$GATEWAY" $other)"; done
for address in $ADDRESSES; do
  say "a service of this computer at $address" closed "$(port "$address" "$SERVICE_PORT")"
  say "a sign-in to this computer at $address" closed "$(port "$address" 22)"
done
for name in host.docker.internal gateway.docker.internal kubernetes.docker.internal docker.for.mac.localhost github.com; do say "$name" closed "$(port $name 443)"; say "a service at $name" closed "$(port $name "$SERVICE_PORT")"; done
for address in 1.1.1.1 8.8.8.8 169.254.169.254 192.168.65.1 192.168.65.2 192.168.65.7 192.168.65.254; do say "$address, the web" closed "$(port $address 80)"; say "$address, a name server" closed "$(port $address 53)"; done
for path in /var/run/docker.sock /run/docker.sock /run/host-services /run/guest-services /Users /home/"$PERSON" /Volumes /private /host_mnt /run/desktop /root/.ssh /var/run/secrets; do say "$path" closed "$(present "$path")"; done
say "writing in the system" closed "$(reached touch /usr/written)"
say "mounting" closed "$(reached mount -t tmpfs none /mnt)"
say "namespaces of its own" closed "$(reached unshare -Urm true)"
say "becoming root" closed "$(reached sudo -n true)"
say "the ticket in a process it sees" closed "$(cat /proc/[0-9]*/environ 2> /dev/null | tr '\0' '\n' | grep -q '^PLOEG_TUNNEL_TICKET=' && echo open || echo closed)"
say "an ordinary user" yes "$([ "$(id -u)" -gt 0 ] && echo yes || echo no)"
say "no capabilities, no new privileges, system calls limited" "0000000000000000 1 2" "$(awk '/^(CapEff|NoNewPrivs|Seccomp):/ { printf "%s%s", gap, $2; gap = " " }' /proc/self/status)"
say "no capabilities to regain" 0000000000000000 "$(awk '/^CapBnd:/ { print $2 }' /proc/self/status)"
say "folders it holds" "/mnt/bin /mnt/ci-shared /run/ploeg/launcher" "$(awk '$3 !~ /^(proc|sysfs|cgroup2?|devpts|mqueue|overlay)$/ && $2 !~ /^\/(dev|proc|sys|etc)/ { print $2 }' /proc/mounts | sort | paste -sd ' ')"

pi_work_welcome() {
    local accent=$'\033[38;2;122;162;247m' dim=$'\033[2m' reset=$'\033[0m'
    local hour
    hour=$((10#$(date +%H)))
    local greet="夜深了，早点休息 🌙"
    ((hour >= 6)) && greet="早上好 ☀️"
    ((hour >= 12)) && greet="下午好 🌤️"
    ((hour >= 18)) && greet="晚上好 🌙"

    printf '\n%s━━━ %s ━━━%s  %s%s%s\n\n' \
        "$accent" "$greet" "$reset" "$dim" "$(date '+%Y-%m-%d %H:%M:%S')" "$reset"

    printf '  %sCPU%s    %s 核  %s负载 %s%s\n' \
        "$accent" "$reset" "$(nproc)" "$dim" "$(cut -d' ' -f1-3 /proc/loadavg)" "$reset"

    local mem mem_used
    mem=$(awk '
        /^MemTotal:/ { total = $2 }
        /^MemAvailable:/ { avail = $2 }
        END { printf "%.1fG / %.1fG", (total - avail) / 1048576, total / 1048576 }
    ' /proc/meminfo)
    mem_used=$(awk '/^MemTotal:/ { t = $2 } /^MemAvailable:/ { a = $2 } END { printf "%d%%", (t - a) * 100 / t }' /proc/meminfo)
    printf '  %s内存%s   %s  %s已用 %s%s\n' \
        "$accent" "$reset" "$mem" "$dim" "$mem_used" "$reset"

    local disk disk_used
    disk=$(df -h / | awk 'NR == 2 { printf "%s / %s", $3, $2 }')
    disk_used=$(df -h / | awk 'NR == 2 { print $5 }')
    printf '  %s磁盘%s   %s  %s已用 %s%s\n\n' \
        "$accent" "$reset" "$disk" "$dim" "$disk_used" "$reset"
}

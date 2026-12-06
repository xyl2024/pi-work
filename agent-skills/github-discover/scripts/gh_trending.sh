#!/usr/bin/env bash
# GitHub Trending 抓取：gh api 拿页面 HTML，系统 perl（≥5.16）解析。
# 依赖：gh（已认证或 GH_TOKEN）、perl、bash 4+（Linux/macOS/WSL，不支持原生 Windows）。
# 用法: gh_trending.sh [--since daily|weekly|monthly] [--lang python] [--limit 15]
set -euo pipefail

since=daily
lang=""
limit=15

while [[ $# -gt 0 ]]; do
  case "$1" in
    --since) since="${2-}"; [[ -n "$since" ]] || { echo "--since 需要一个值" >&2; exit 2; }; shift 2 ;;
    --lang)  lang="${2-}";  [[ -n "$lang" ]]  || { echo "--lang 需要一个值"  >&2; exit 2; }; shift 2 ;;
    --limit) limit="${2-}"; [[ -n "$limit" ]] || { echo "--limit 需要一个值" >&2; exit 2; }; shift 2 ;;
    -h|--help) sed -n '2,4p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数: $1（用 -h 看用法）" >&2; exit 2 ;;
  esac
done

case "$since" in
  daily|weekly|monthly) ;;
  *) echo "--since 只能是 daily|weekly|monthly，收到: $since" >&2; exit 2 ;;
esac

if ! [[ "$limit" =~ ^[1-9][0-9]*$ ]]; then
  echo "--limit 需要正整数，收到: $limit" >&2; exit 2
fi

url="https://github.com/trending?since=${since}"
if [[ -n "$lang" ]]; then
  # + 和 # 之类不编码会变成空格/fragment，c++ 更会直接搜不到
  enc=$(printf '%s' "$lang" | perl -pe 's/([^A-Za-z0-9._~-])/sprintf("%%%02X",ord($1))/ge')
  url="${url}&language=${enc}"
fi

# 先拿到完整响应再解析：gh 失败（未装/未登录/限流/断网）时不能伪装成「页面为空」
if ! page=$(gh api "$url"); then
  echo "gh api 请求失败，原因见上面 gh 的报错。依次检查：gh 是否安装、gh auth status 是否已登录、是否触发限流、网络是否可达。" >&2
  exit 1
fi

printf '%s' "$page" | SINCE="$since" LIMIT="$limit" perl -0777 -ne '
use strict;
use warnings;
use utf8;
use Encode ();
binmode(STDOUT, ":encoding(UTF-8)");
binmode(STDERR, ":encoding(UTF-8)");

my $limit = $ENV{LIMIT} || 15;
my %label = (daily => "today", weekly => "this week", monthly => "this month");
my $period = $label{$ENV{SINCE}} // "today";
my %ent = (amp => "&", lt => "<", gt => ">", quot => chr(34), apos => chr(39),
           nbsp => " ", mdash => "-", ndash => "-", hellip => "...", copy => "(c)");

sub clean {
  my $s = Encode::decode("UTF-8", shift // "", Encode::FB_DEFAULT);
  $s =~ s/<[^>]+>//g;
  $s =~ s/&#x([0-9a-fA-F]+);/chr(hex $1)/ge;
  $s =~ s/&#(\d+);/chr $1/ge;
  $s =~ s/&([a-zA-Z]+);/exists $ent{$1} ? $ent{$1} : "&$1;"/ge;
  $s =~ s/\s+/ /g;
  $s =~ s/^\s+|\s+$//g;
  return $s;
}
sub short {
  my $s = shift;
  if ($s >= 1000) { my $v = sprintf("%.1f", $s / 1000); $v =~ s/\.0$//; return "${v}k"; }
  return $s;
}

# 宽松计数：GitHub 改 class 名时也要能区分「真没数据」和「结构变了」
my $blocks = () = /<article\b[^>]*class="[^"]*Box-row/g;
my $n = 0;
my $skipped = 0;
while (/<article\b[^>]*class="[^"]*Box-row[^"]*"[^>]*>(.*?)<\/article>/gs) {
  last if $n >= $limit;
  my $b = $1;
  my ($repo) = $b =~ m{<h2[^>]*>.*?href="/([^"/?#]+/[^"/?#]+)"}s;
  if (!defined $repo) { $skipped++; next }
  my ($desc) = $b =~ m{<p class="col-9[^"]*"[^>]*>(.*?)</p>}s;
  my ($lang) = $b =~ m{itemprop="programmingLanguage">\s*([^<]+?)\s*<}s;
  my ($stars) = $b =~ m{href="/[^"]+/stargazers"[^>]*>\s*(?:<[^>]+>\s*)*([\d,]+)}s;
  my ($forks) = $b =~ m{href="/[^"]+/forks"[^>]*>\s*(?:<[^>]+>\s*)*([\d,]+)}s;
  my ($gain) = $b =~ m{([\d,]+)\s+stars\s+(?:today|this week|this month)}s;

  for ($stars, $forks, $gain) { $_ = defined $_ ? do { (my $x = $_) =~ tr/,//d; $x } : undef }

  $n++;
  my @meta = ("\x{2605} " . (defined $stars ? short($stars) : "?"));
  push @meta, "+" . short($gain) . " $period" if defined $gain;
  push @meta, "fork " . short($forks) if defined $forks;
  push @meta, clean($lang) if defined $lang;
  printf "%2d. %s  %s\n", $n, $repo, join(" \x{b7} ", @meta);
  my $d = clean($desc);
  if (length $d) {
    # 按字符截断，中文不会被切坏字节
    printf "    %s\n", length($d) > 160 ? substr($d, 0, 159) . "\x{2026}" : $d;
  }
  printf "    https://github.com/%s\n", $repo;
}

print STDERR "跳过 $skipped 个解析不出的条目（页面结构可能局部变了）。\n" if $skipped;

if ($n == 0) {
  if ($blocks == 0) {
    print STDERR "该条件没有 Trend 结果（页面里没有条目），换个周期或语言再试。\n";
    exit 0;
  }
  print STDERR "页面有 $blocks 个条目但一个都没解析出来，GitHub 页面结构可能变了。\n";
  exit 1;
}
'

#!/usr/bin/env bash
# Adds the five names Clerk needs at firebird.crewchiefsteve.com to the
# crewchiefsteve.com zone in Route 53. New names only: nothing that exists
# today is changed or removed. See MOVE.md, step 2.
# Run from C:\firebird after: aws login
set -e
AWS="/c/Program Files/Amazon/AWSCLIV2/aws.exe"
ZONE=$("$AWS" route53 list-hosted-zones-by-name --dns-name crewchiefsteve.com --query "HostedZones[?Name=='crewchiefsteve.com.'].Id" --output text | sed 's|/hostedzone/||')
echo "zone: $ZONE"
"$AWS" route53 change-resource-record-sets --hosted-zone-id "$ZONE" --change-batch file://ops/clerk-move-dns.json --query "ChangeInfo.Status" --output text

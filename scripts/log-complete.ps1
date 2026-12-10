$body = @{
    jsonrpc = '2.0'
    method = 'tools/call'
    params = @{
        name = 'agent_log'
        arguments = @{
            message = 'FSD created and enriched for SA4E-449'
            level = 'info'
            meta = @{
                ticket_key = 'SA4E-449'
                agent_name = 'TA'
                step = 'FSD-Enrich'
                status = 'DONE'
            }
        }
    }
    id = 1
} | ConvertTo-Json -Depth 5

$response = Invoke-WebRequest -Uri 'http://localhost:9183/mcp' -Method POST -ContentType 'application/json' -Body $body -TimeoutSec 30
$response.Content
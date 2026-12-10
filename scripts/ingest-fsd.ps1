$body = @{
    jsonrpc = '2.0'
    method = 'tools/call'
    params = @{
        name = 'mem_ingest'
        arguments = @{
            title = 'SA4E-449 FSD — Workspace Indexing: sync race + 36 file fetch failed + thiếu trạng thái file'
            content = (Get-Content 'C:\Users\ASUS\orca\workspaces\SDLC-Agents-4-Enterprise\SA4E-449\documents\SA4E-449\FSD.md' -Raw)
            tags = @('fsd', 'SA4E-449', 'specification', 'sdlc')
        }
    }
    id = 1
} | ConvertTo-Json -Depth 10

$response = Invoke-WebRequest -Uri 'http://localhost:9183/mcp' -Method POST -ContentType 'application/json' -Body $body -TimeoutSec 60
$response.Content
import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(100)
  const [tally, setTally] = useState({})
  const [lastBody, setLastBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [strategy, setStrategy] = useState('round-robin')
  
  // Real-time metric states
  const [latencySum, setLatencySum] = useState(0)
  const [latencyCount, setLatencyCount] = useState(0)
  const [successCount, setSuccessCount] = useState(0)
  const [activeHits, setActiveHits] = useState({
    'Node 1': false,
    'Node 2': false,
    'Node 3': false,
    'unknown': false,
    'error': false
  })
  const [isLogExpanded, setIsLogExpanded] = useState(true)
  const [copySuccess, setCopySuccess] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState('')

  const handleCopyCmd = (cmd) => {
    navigator.clipboard.writeText(cmd)
    setCopiedCmd(cmd)
    setTimeout(() => setCopiedCmd(''), 2000)
  }

  // System Logs & Cookie States
  const [logs, setLogs] = useState([])
  const [cookieActive, setCookieActive] = useState(document.cookie.includes('name=Cuong Thieu'))

  function addLogEntry(type, message, status = 'info') {
    const time = new Date().toLocaleTimeString()
    const id = Math.random().toString(36).substring(2, 9)
    setLogs(prev => [{ id, time, type, message, status }, ...prev].slice(0, 50))
  }

  function toggleCookie() {
    if (cookieActive) {
      document.cookie = 'name=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
      setCookieActive(false)
      addLogEntry('SYSTEM', 'Cookie name=Cuong Thieu removed from browser')
    } else {
      document.cookie = 'name=Cuong Thieu; path=/'
      setCookieActive(true)
      addLogEntry('SYSTEM', 'Cookie name=Cuong Thieu injected into browser')
    }
  }

  function handleStrategyChange(val) {
    setStrategy(val)
    if (val === 'sticky') {
      document.cookie = 'name=Cuong Thieu; path=/'
      setCookieActive(true)
      addLogEntry('SYSTEM', 'Cookie name=Cuong Thieu automatically set for Sticky Session strategy.')
    } else {
      document.cookie = 'name=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
      setCookieActive(false)
      addLogEntry('SYSTEM', 'Cookie name=Cuong Thieu removed.')
    }
  }

  async function send(opts = {}) {
    const activeCount = opts.count !== undefined ? opts.count : count
    const activeStrategy = opts.strategy !== undefined ? opts.strategy : strategy
    const delay = opts.delay !== undefined ? opts.delay : null
    const err = opts.err !== undefined ? opts.err : null

    // Sync input UI states if run from scenario
    if (opts.count !== undefined) setCount(opts.count)
    if (opts.strategy !== undefined) setStrategy(opts.strategy)

    setBusy(true)
    setLatencySum(0)
    setLatencyCount(0)
    setSuccessCount(0)
    
    const counts = {
      'Node 1': 0,
      'Node 2': 0,
      'Node 3': 0,
      'unknown': 0,
      'error': 0
    }
    setTally(counts)
    let body = ''
    let latenciesAcc = 0
    let successAcc = 0

    // Visual trigger helper for live traffic light display
    const triggerHit = (node) => {
      setActiveHits(prev => ({ ...prev, [node]: true }))
      setTimeout(() => {
        setActiveHits(prev => ({ ...prev, [node]: false }))
      }, 150)
    }

    let url = '/api'
    const queryParams = []
    if (delay !== null) queryParams.push(`delay=${delay}`)
    if (err !== null) queryParams.push(`err=${err}`)
    if (queryParams.length > 0) {
      url += '?' + queryParams.join('&')
    }

    addLogEntry('SYSTEM', `Injecting ${activeCount} requests under strategy "${activeStrategy}" to ${url}...`)

    const reqs = Array.from({ length: activeCount }, () => {
      const startTime = performance.now()
      return fetch(url, {
        headers: {
          'X-Load-Balancer': activeStrategy
        },
        credentials: 'same-origin'
      })
        .then(async (r) => {
          const endTime = performance.now()
          const latency = Math.round(endTime - startTime)
          latenciesAcc += latency
          
          const node = r.headers.get('X-Node') || 'unknown'
          body = await r.text()

          if (!r.ok) {
            counts['error'] = (counts['error'] || 0) + 1
            triggerHit('error')
            addLogEntry('REQUEST_ERR', `GET ${url} -> ${node} (Status: ${r.status}) (${latency}ms) [Cookie: ${document.cookie.includes('name=Cuong Thieu') ? 'name=Cuong Thieu' : 'none'}]`, 'error')
          } else {
            successAcc += 1
            counts[node] = (counts[node] || 0) + 1
            triggerHit(node)
            const hasCookie = document.cookie.includes('name=Cuong Thieu')
            addLogEntry('REQUEST', `GET ${url} -> ${node} (${latency}ms) [Cookie: ${hasCookie ? 'name=Cuong Thieu' : 'none'}]`, node)
          }
        })
        .catch(() => {
          const endTime = performance.now()
          const latency = Math.round(endTime - startTime)
          latenciesAcc += latency
          counts['error'] = (counts['error'] || 0) + 1
          triggerHit('error')
          addLogEntry('REQUEST', `GET ${url} -> Connection Failed`, 'error')
        })
    })

    // Slice requests into batches to simulate streaming load and prevent connection blockages
    const batchSize = 15
    for (let i = 0; i < reqs.length; i += batchSize) {
      const batch = reqs.slice(i, i + batchSize)
      await Promise.all(batch)
      
      // Update intermediate counts and stats for responsive ui updates
      setTally({ ...counts })
      setLatencySum(latenciesAcc)
      setLatencyCount(i + batch.length)
      setSuccessCount(successAcc)
      setLastBody(body)
      
      // Slight delay between batches for visualization
      await new Promise(r => setTimeout(r, 60))
    }

    addLogEntry('SYSTEM', `Finished injecting ${activeCount} requests.`)
    setBusy(false)
  }

  async function runScenario(scenarioKey) {
    if (busy) return
    
    switch (scenarioKey) {
      case 'round-robin':
        // Clear cookie
        document.cookie = 'name=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        setCookieActive(false)
        addLogEntry('SYSTEM', 'Scenario 1: Round Robin (Default) - Reset cookie & Send 100 requests')
        await send({ count: 100, strategy: 'round-robin' })
        break
      case 'sticky':
        // Set cookie
        document.cookie = 'name=Cuong Thieu; path=/'
        setCookieActive(true)
        addLogEntry('SYSTEM', 'Scenario 2: Sticky Session - Set cookie name=Cuong Thieu & Send 100 requests')
        await send({ count: 100, strategy: 'sticky' })
        break
      case 'weighted':
        // Clear cookie
        document.cookie = 'name=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        setCookieActive(false)
        addLogEntry('SYSTEM', 'Scenario 3: Weighted Round Robin - Send 100 requests with weighted header')
        await send({ count: 100, strategy: 'weighted' })
        break
      case 'latency':
        // Clear cookie
        document.cookie = 'name=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        setCookieActive(false)
        addLogEntry('SYSTEM', 'Scenario 4: Simulate Latency Spike (500ms) - Send 50 requests with delay=500')
        await send({ count: 50, strategy: 'round-robin', delay: 500 })
        break
      case 'error':
        // Clear cookie
        document.cookie = 'name=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        setCookieActive(false)
        addLogEntry('SYSTEM', 'Scenario 5: Simulate HTTP 500 Error - Send 150 requests with err=500')
        await send({ count: 150, strategy: 'round-robin', err: 500 })
        break
      default:
        break
    }
  }

  async function testCookieOnly() {
    setBusy(true)
    setLatencySum(0)
    setLatencyCount(0)
    setSuccessCount(0)
    
    const testCount = 10
    const counts = {
      'Node 1': 0,
      'Node 2': 0,
      'Node 3': 0,
      'unknown': 0,
      'error': 0
    }
    setTally(counts)
    let body = ''
    let latenciesAcc = 0
    let successAcc = 0

    const triggerHit = (node) => {
      setActiveHits(prev => ({ ...prev, [node]: true }))
      setTimeout(() => {
        setActiveHits(prev => ({ ...prev, [node]: false }))
      }, 150)
    }

    addLogEntry('SYSTEM', `Starting Cookie-only routing test (${testCount} requests, NO HEADERS)...`)

    const reqs = Array.from({ length: testCount }, () => {
      const startTime = performance.now()
      return fetch('/api', {
        credentials: 'same-origin'
      })
        .then(async (r) => {
          const endTime = performance.now()
          const latency = Math.round(endTime - startTime)
          latenciesAcc += latency
          successAcc += 1
          
          const node = r.headers.get('X-Node') || 'unknown'
          counts[node] = (counts[node] || 0) + 1
          triggerHit(node)
          body = await r.text()
          
          const hasCookie = document.cookie.includes('name=Cuong Thieu')
          addLogEntry('COOKIE_TEST', `GET /api -> ${node} (Payload: "${body}") in ${latency}ms [Cookie: ${hasCookie ? 'name=Cuong Thieu' : 'none'}]`, node)
        })
        .catch(() => {
          const endTime = performance.now()
          const latency = Math.round(endTime - startTime)
          latenciesAcc += latency
          counts['error'] = (counts['error'] || 0) + 1
          triggerHit('error')
          addLogEntry('COOKIE_TEST', `GET /api -> Connection Error in ${latency}ms`, 'error')
        })
    })

    const batchSize = 5
    for (let i = 0; i < reqs.length; i += batchSize) {
      const batch = reqs.slice(i, i + batchSize)
      await Promise.all(batch)
      
      setTally({ ...counts })
      setLatencySum(latenciesAcc)
      setLatencyCount(i + batch.length)
      setSuccessCount(successAcc)
      setLastBody(body)
      
      await new Promise(r => setTimeout(r, 60))
    }

    addLogEntry('SYSTEM', 'Cookie-only routing test complete.')
    setBusy(false)
  }

  const avgLatency = latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0
  const successRate = latencyCount > 0 ? Math.round((successCount / latencyCount) * 100) : 0

  const handleCopy = () => {
    navigator.clipboard.writeText(lastBody)
    setCopySuccess(true)
    setTimeout(() => setCopySuccess(false), 2000)
  }

  // Node static configurations representing their system specs
  const nodeSpecs = [
    {
      id: 'Node 1',
      name: 'Node 1',
      cpu: '0.25 vCPU',
      memory: '256 MB',
      response: '1',
      colorClass: '1',
      info: 'Micro Node'
    },
    {
      id: 'Node 2',
      name: 'Node 2',
      cpu: '0.50 vCPU',
      memory: '512 MB',
      response: 'Cận thị',
      colorClass: '2',
      info: 'Medium Node'
    },
    {
      id: 'Node 3',
      name: 'Node 3',
      cpu: '0.75 vCPU',
      memory: '768 MB',
      response: '3',
      colorClass: '3',
      info: 'Performance Node'
    }
  ]

  const totalHits = Object.values(tally).reduce((a, b) => a + b, 0) || 1

  return (
    <div className="dashboard-container">
      {/* Header section */}
      <header style={{ marginBottom: '32px' }}>
        <h1 className="dashboard-title">HTTPS Load Balancer Dashboard</h1>
        <div className="dashboard-subtitle">
          <span className={`status-dot ${busy ? 'active' : 'active'}`}></span>
          <span style={{ fontSize: '0.9rem' }}>
            {busy ? 'Simulating heavy traffic load...' : 'System Status: Active & Operational'}
          </span>
        </div>
      </header>

      {/* Main Grid */}
      <div className="dashboard-grid">
        {/* Left column: Configurations */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="card">
            <h2 style={{ fontSize: '1.25rem', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <svg className="icon" viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
              Traffic Simulator
            </h2>

            {/* Slider count */}
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span className="form-label" style={{ margin: 0 }}>Request Count</span>
                <span style={{ fontFamily: 'Fira Code', fontSize: '0.9rem', color: 'var(--primary)' }}>{count} reqs</span>
              </div>
              <div className="slider-container">
                <input
                  type="range"
                  min="10"
                  max="500"
                  step="10"
                  value={count}
                  disabled={busy}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
                <input
                  type="number"
                  className="number-input"
                  min="1"
                  max="1000"
                  value={count}
                  disabled={busy}
                  onChange={(e) => setCount(Math.max(1, Number(e.target.value)))}
                />
              </div>
            </div>

            {/* Load Balancing Algorithm Selector */}
            <div className="form-group" style={{ marginBottom: '24px' }}>
              <span className="form-label">Load Balancing Algorithm</span>
              <div className="strategy-list">
                {[
                  { id: 'round-robin', name: 'Round Robin', desc: 'Standard sequential cycle distribution' },
                  { id: 'weighted', name: 'Weighted Round Robin', desc: 'Routes relative to node specs (3:2:1)' },
                  { id: 'least-conn', name: 'Least Connections', desc: 'Routes to node with fewest active requests' },
                  { id: 'ip-hash', name: 'IP Hash', desc: 'Pins requests to a single node based on client IP' },
                  { id: 'sticky', name: 'Sticky Session (Cookie)', desc: 'Routes via "Cuong Thieu" cookie to Node 2' }
                ].map((item) => (
                  <div
                    key={item.id}
                    className={`strategy-card ${strategy === item.id ? 'active' : ''}`}
                    onClick={() => !busy && handleStrategyChange(item.id)}
                    style={{ cursor: busy ? 'not-allowed' : 'pointer', opacity: busy && strategy !== item.id ? 0.6 : 1 }}
                  >
                    <div className="strategy-name" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      {item.name}
                      {strategy === item.id && (
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--primary)', boxShadow: '0 0 8px var(--primary)' }}></span>
                      )}
                    </div>
                    <div className="strategy-desc">{item.desc}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Submit Button */}
            <button className="btn-primary" onClick={send} disabled={busy}>
              {busy ? (
                <>
                  <div className="spinner"></div>
                  Sending {count} Requests...
                </>
              ) : (
                <>
                  <svg className="icon" style={{ marginRight: '8px' }} viewBox="0 0 24 24"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                  Inject Traffic Load
                </>
              )}
            </button>
          </div>

          {/* Demo & Test Scenarios Card */}
          <div className="card">
            <h2 style={{ fontSize: '1.25rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <svg className="icon" viewBox="0 0 24 24"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>
              Demo & Test Scenarios
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '16px' }}>
              Quickly run the system demonstration scenarios.
            </p>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Scenario 1 */}
              <div className="scenario-item">
                <div className="scenario-info">
                  <div className="scenario-title">1. Round Robin (Default)</div>
                  <div className="scenario-desc">Send 100 requests; load is distributed evenly ~33% per node.</div>
                </div>
                <button className="btn-scenario" onClick={() => runScenario('round-robin')} disabled={busy}>Run</button>
              </div>

              {/* Scenario 2 */}
              <div className="scenario-item">
                <div className="scenario-info">
                  <div className="scenario-title">2. Sticky Session (Cookie)</div>
                  <div className="scenario-desc">Route 100% of requests to Node 2 via browser session cookie.</div>
                </div>
                <button className="btn-scenario" onClick={() => runScenario('sticky')} disabled={busy}>Run</button>
              </div>

              {/* Scenario 3 */}
              <div className="scenario-item">
                <div className="scenario-info">
                  <div className="scenario-title">3. Weighted Round Robin</div>
                  <div className="scenario-desc">Send requests distributed proportionally by node weights (1:2:3).</div>
                </div>
                <button className="btn-scenario" onClick={() => runScenario('weighted')} disabled={busy}>Run</button>
              </div>

              {/* Scenario 4 */}
              <div className="scenario-item">
                <div className="scenario-info">
                  <div className="scenario-title">4. Network Latency Spike</div>
                  <div className="scenario-desc">Send 50 requests with 500ms delay to simulate latency peaks.</div>
                </div>
                <button className="btn-scenario" style={{ borderColor: 'var(--warning)', color: 'var(--warning)' }} onClick={() => runScenario('latency')} disabled={busy}>Run</button>
              </div>

              {/* Scenario 5 */}
              <div className="scenario-item">
                <div className="scenario-info">
                  <div className="scenario-title">5. HTTP 500 Error Spike</div>
                  <div className="scenario-desc">Send 150 requests with HTTP 500 status to trigger Telegram alerts.</div>
                </div>
                <button className="btn-scenario" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }} onClick={() => runScenario('error')} disabled={busy}>Run</button>
              </div>
            </div>
          </div>

          {/* Cookie Routing Tester Card */}
          <div className="card">
            <h2 style={{ fontSize: '1.25rem', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <svg className="icon" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8z"/><circle cx="12" cy="8" r="1.5"/><circle cx="8" cy="12" r="1.5"/><circle cx="16" cy="12" r="1.5"/><circle cx="12" cy="16" r="1.5"/></svg>
              Cookie Routing Tester
            </h2>
            <div className="form-group" style={{ marginBottom: '16px' }}>
              <div className="switch-container" onClick={toggleCookie} style={{ opacity: busy ? 0.6 : 1, cursor: busy ? 'not-allowed' : 'pointer' }}>
                <div>
                  <div className="switch-text">Cookie: `name=Cuong Thieu`</div>
                  <div className="switch-subtext">
                    {cookieActive ? 'Status: Active (Routes to Node 2)' : 'Status: Inactive (Routes Round-Robin)'}
                  </div>
                </div>
                <label className="switch" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={cookieActive}
                    disabled={busy}
                    onChange={toggleCookie}
                  />
                  <span className="slider"></span>
                </label>
              </div>
            </div>
            
            <button 
              className="btn-primary" 
              onClick={testCookieOnly} 
              disabled={busy}
              style={{ background: 'linear-gradient(135deg, #8B5CF6 0%, #6D28D9 100%)', boxShadow: '0 4px 15px rgba(139, 92, 246, 0.2)' }}
            >
              {busy ? (
                <>
                  <div className="spinner"></div>
                  Testing Cookie...
                </>
              ) : (
                <>
                  <svg className="icon" style={{ marginRight: '8px' }} viewBox="0 0 24 24"><path d="M12 2v20M17 5l-5-5-5 5"/></svg>
                  Test Native Cookie (No Headers)
                </>
              )}
            </button>
          </div>

          {/* Quick Metrics mini card */}
          {latencyCount > 0 && (
            <div className="card" style={{ padding: '20px' }}>
              <h3 style={{ fontSize: '1rem', marginBottom: '16px', color: 'var(--text-secondary)' }}>Performance Summary</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                  <span className="text-secondary">Average Latency:</span>
                  <span style={{ fontFamily: 'Fira Code', fontWeight: 'bold' }}>{avgLatency} ms</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                  <span className="text-secondary">Success Rate:</span>
                  <span className={successRate === 100 ? 'text-success' : 'text-warning'} style={{ fontFamily: 'Fira Code', fontWeight: 'bold' }}>
                    {successRate}%
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                  <span className="text-secondary">Requests Processed:</span>
                  <span style={{ fontFamily: 'Fira Code' }}>{latencyCount} / {count}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right column: Load Balancer status and Node cluster */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Traffic flow simulator visualization */}
          <div className="flow-visualization">
            <div className={`flow-node ${busy ? 'active' : ''}`}>
              <div className="flow-node-icon">
                <svg className="icon" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"/></svg>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Client</span>
            </div>

            <div className="flow-line">
              {busy && <div className="flow-line-pulse"></div>}
            </div>

            <div className={`flow-node ${busy ? 'active' : ''}`}>
              <div className="flow-node-icon" style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}>
                NGX
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Nginx LB</span>
            </div>

            <div className="flow-line">
              {busy && <div className="flow-line-pulse" style={{ animationDelay: '0.5s' }}></div>}
            </div>

            <div className={`flow-node ${busy ? 'active' : ''}`}>
              <div className="flow-node-icon" style={{ borderColor: 'var(--success)', color: 'var(--success)' }}>
                <svg className="icon" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="8" rx="2" ry="2"/><rect x="2" y="14" width="20" height="8" rx="2" ry="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Cluster</span>
            </div>
          </div>

          {/* Node Cards Cluster Grid */}
          <div className="nodes-grid">
            {nodeSpecs.map((node) => {
              const nodeCount = tally[node.id] || 0
              const percentage = Math.round((nodeCount / totalHits) * 100)
              const isActive = activeHits[node.id]

              return (
                <div 
                  key={node.id} 
                  className={`node-card ${isActive ? `node-active-${node.colorClass}` : ''}`}
                >
                  {/* Inside active flashing border indicator */}
                  <div className={`node-hit-indicator ${isActive ? 'active' : ''}`}></div>

                  <div className="node-header">
                    <span className="node-title">{node.name}</span>
                    <span className="node-badge">{node.info}</span>
                  </div>

                  {/* Hardware specs */}
                  <div className="node-specs">
                    <div className="node-spec-item">
                      <span>CPU limit:</span>
                      <span style={{ color: 'var(--text-primary)' }}>{node.cpu}</span>
                    </div>
                    <div className="node-spec-item">
                      <span>Memory:</span>
                      <span style={{ color: 'var(--text-primary)' }}>{node.memory}</span>
                    </div>
                    <div className="node-spec-item">
                      <span>Response payload:</span>
                      <span style={{ fontFamily: 'Fira Code', color: 'var(--primary)' }}>"{node.response}"</span>
                    </div>
                  </div>

                  {/* Distribution progress bar */}
                  <div className="distribution-container">
                    <div className="distribution-header">
                      <span>Tally Rate</span>
                      <span className="distribution-value">{nodeCount} reqs ({percentage}%)</span>
                    </div>
                    <div className="progress-bar-bg">
                      <div 
                        className={`progress-bar-fill node-fill-${node.colorClass}`} 
                        style={{ width: `${percentage}%` }}
                      ></div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Error and Unknown handling nodes display */}
          {((tally['unknown'] > 0) || (tally['error'] > 0)) && (
            <div style={{ display: 'flex', gap: '16px' }}>
              {tally['unknown'] > 0 && (
                <div className="card" style={{ flex: 1, padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Unknown Headers</span>
                    <h4 style={{ fontSize: '1.25rem', marginTop: '4px' }}>{tally['unknown']} requests</h4>
                  </div>
                  <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: 'var(--color-node-unknown)' }}></span>
                </div>
              )}
              {tally['error'] > 0 && (
                <div className="card" style={{ flex: 1, padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderColor: 'var(--color-node-error)' }}>
                  <div>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Connection Failures</span>
                    <h4 className="text-danger" style={{ fontSize: '1.25rem', marginTop: '4px' }}>{tally['error']} requests</h4>
                  </div>
                  <span className="status-dot" style={{ background: 'var(--color-node-error)', width: '12px', height: '12px' }}></span>
                </div>
              )}
            </div>
          )}

          {/* Real-time Terminal Console */}
          <div className="card terminal-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: '320px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="terminal-dot red"></span>
                <span className="terminal-dot yellow"></span>
                <span className="terminal-dot green"></span>
                <span style={{ marginLeft: '6px', fontFamily: 'Outfit, sans-serif' }}>System Logs & Request Console</span>
              </h3>
              <button 
                className="copy-btn" 
                onClick={() => { setLogs([]); addLogEntry('SYSTEM', 'Console cleared.') }}
                style={{ position: 'static', padding: '4px 12px' }}
              >
                Clear
              </button>
            </div>

            <div className="terminal-screen">
              {logs.length === 0 ? (
                <div className="terminal-empty">No requests logged yet. Inject some traffic to see live logs!</div>
              ) : (
                logs.map((log) => {
                  let logClass = 'log-info';
                  if (log.status === 'Node 1') logClass = 'log-node1';
                  else if (log.status === 'Node 2') logClass = 'log-node2';
                  else if (log.status === 'Node 3') logClass = 'log-node3';
                  else if (log.status === 'error') logClass = 'log-error';
                  else if (log.status === 'SYSTEM') logClass = 'log-system';

                  return (
                    <div key={log.id} className={`terminal-line ${logClass}`}>
                      <span className="terminal-time">[{log.time}]</span>{' '}
                      <span className="terminal-badge">[{log.type}]</span>{' '}
                      <span className="terminal-text">{log.message}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Collapsible Last Response Code Viewer */}
          {lastBody && (
            <div className="card payload-card" style={{ padding: '18px 24px' }}>
              <div className="payload-header" onClick={() => setIsLogExpanded(!isLogExpanded)}>
                <div className="payload-title-group">
                  <svg 
                    className="icon text-secondary" 
                    style={{ transform: isLogExpanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} 
                    viewBox="0 0 24 24"
                  >
                    <path d="M9 18l6-6-6-6"/>
                  </svg>
                  <h3 style={{ fontSize: '1rem', fontWeight: 600 }}>Last Response Details</h3>
                </div>
                <span className="text-secondary" style={{ fontSize: '0.75rem' }}>
                  {isLogExpanded ? 'Collapse' : 'Expand'}
                </span>
              </div>
              
              {isLogExpanded && (
                <div className="payload-body">
                  <button className="copy-btn" onClick={handleCopy}>
                    {copySuccess ? (
                      <>
                        <svg className="icon" viewBox="0 0 24 24" style={{ stroke: 'var(--success)' }}><path d="M20 6L9 17l-5-5"/></svg>
                        Copied!
                      </>
                    ) : (
                      <>
                        <svg className="icon" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        Copy
                      </>
                    )}
                  </button>
                  <pre className="code-block">
                    <code>{lastBody}</code>
                  </pre>
                </div>
              )}
            </div>
          )}

        </div>
      </div>
    </div>
  )
}

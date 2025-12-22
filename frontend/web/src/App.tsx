import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface NodeData {
  id: string;
  name: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [nodes, setNodes] = useState<NodeData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingNode, setCreatingNode] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newNodeData, setNewNodeData] = useState({ name: "", value: "", description: "" });
  const [selectedNode, setSelectedNode] = useState<NodeData | null>(null);
  const [decryptedValue, setDecryptedValue] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [dashboardStats, setDashboardStats] = useState({ total: 0, verified: 0, avgValue: 0, recent: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        setTransactionStatus({ visible: true, status: "error", message: "FHEVM initialization failed" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setNodes([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const nodesList: NodeData[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          nodesList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {}
      }
      setNodes(nodesList);
      updateDashboardStats(nodesList);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setNodes([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateDashboardStats = (nodeList: NodeData[]) => {
    const total = nodeList.length;
    const verified = nodeList.filter(n => n.isVerified).length;
    const avgValue = nodeList.length > 0 ? nodeList.reduce((sum, n) => sum + n.publicValue1, 0) / nodeList.length : 0;
    const recent = nodeList.filter(n => Date.now()/1000 - n.timestamp < 60 * 60 * 24 * 7).length;
    setDashboardStats({ total, verified, avgValue, recent });
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet to create" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ visible: true, status: "error", message: "Wait for FHEVM initialization" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createNode = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingNode(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating node with FHE" });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      const value = parseInt(newNodeData.value) || 0;
      const businessId = `node-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, value);
      const tx = await contract.createBusinessData(
        businessId,
        newNodeData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        Math.floor(Math.random() * 100),
        0,
        newNodeData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction" });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Node created" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewNodeData({ name: "", value: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingNode(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet to decrypt" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ visible: true, status: "success", message: "Data verified" });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption" });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ visible: true, status: "success", message: "Data verified" });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ visible: true, status: "error", message: "Decryption failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const handleAvailabilityCheck = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ visible: true, status: "success", message: "System available" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Check failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const renderDashboard = () => {
    return (
      <div className="dashboard-panels">
        <div className="panel metal-panel">
          <h3>Total Nodes</h3>
          <div className="stat-value">{dashboardStats.total}</div>
          <div className="stat-trend">+{dashboardStats.recent} this week</div>
        </div>
        <div className="panel metal-panel">
          <h3>Verified Data</h3>
          <div className="stat-value">{dashboardStats.verified}/{dashboardStats.total}</div>
          <div className="stat-trend">FHE Verified</div>
        </div>
        <div className="panel metal-panel">
          <h3>Avg Score</h3>
          <div className="stat-value">{dashboardStats.avgValue.toFixed(1)}</div>
          <div className="stat-trend">Performance Index</div>
        </div>
      </div>
    );
  };

  const renderChart = () => {
    return (
      <div className="chart-container">
        <div className="chart-header">
          <h3>Node Distribution</h3>
          <div className="chart-legend">
            <div className="legend-item">
              <div className="legend-color verified"></div>
              <span>Verified</span>
            </div>
            <div className="legend-item">
              <div className="legend-color pending"></div>
              <span>Pending</span>
            </div>
          </div>
        </div>
        <div className="chart-bars">
          {nodes.slice(0, 5).map((node, index) => (
            <div key={index} className="chart-bar">
              <div className="bar-label">{node.name.substring(0, 8)}</div>
              <div className="bar-track">
                <div 
                  className={`bar-fill ${node.isVerified ? 'verified' : 'pending'}`} 
                  style={{ width: `${Math.min(100, node.publicValue1 * 10)}%` }}
                >
                  <span className="bar-value">{node.publicValue1}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderRealTimeBoard = () => {
    return (
      <div className="realtime-board">
        <h3>Live Data Stream</h3>
        <div className="stream-list">
          {nodes.slice(0, 3).map((node, index) => (
            <div key={index} className="stream-item">
              <div className="stream-icon">📡</div>
              <div className="stream-content">
                <div className="stream-title">{node.name}</div>
                <div className="stream-meta">
                  <span>Score: {node.publicValue1}</span>
                  <span>{node.isVerified ? '✅ Verified' : '🔒 Encrypted'}</span>
                </div>
              </div>
              <div className="stream-time">
                {new Date(node.timestamp * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading Cipher DePIN...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>Cipher DePIN Optimizer</h1>
        </div>
        <div className="header-actions">
          <button onClick={handleAvailabilityCheck} className="availability-btn">
            Check System
          </button>
          <button onClick={handleCreateClick} className="create-btn">
            + New Node
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      {!isConnected && (
        <div className="connection-banner">
          <div className="banner-content">
            <span className="banner-icon">🔐</span>
            <div className="banner-text">
              <strong>Connect Wallet</strong> to initialize FHE SDK
            </div>
            <button className="banner-close" onClick={() => setShowConnectPrompt(false)}>×</button>
          </div>
        </div>
      )}
      {showConnectPrompt && (
        <div className="modal-overlay">
          <div className="connect-prompt-modal">
            <div className="modal-header">
              <h2>Connect Wallet</h2>
              <button onClick={() => setShowConnectPrompt(false)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="connect-icon">🔐</div>
              <h3>Wallet Required</h3>
              <p>Connect wallet to enable FHE operations</p>
              <div className="wallet-connect-center">
                <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowConnectPrompt(false)} className="cancel-btn">Cancel</button>
            </div>
          </div>
        </div>
      )}
      <div className="main-content-container">
        <div className="dashboard-section">
          <h2>DePIN Analytics</h2>
          {renderDashboard()}
          <div className="panel metal-panel full-width">
            <h3>FHE Data Flow</h3>
            <div className="fhe-flow">
              <div className="flow-step">
                <div className="step-icon">1</div>
                <div className="step-content">
                  <h4>Encrypt</h4>
                  <p>Node data encrypted with FHE</p>
                </div>
              </div>
              <div className="flow-arrow">→</div>
              <div className="flow-step">
                <div className="step-icon">2</div>
                <div className="step-content">
                  <h4>Store</h4>
                  <p>Encrypted data stored on-chain</p>
                </div>
              </div>
              <div className="flow-arrow">→</div>
              <div className="flow-step">
                <div className="step-icon">3</div>
                <div className="step-content">
                  <h4>Decrypt</h4>
                  <p>Client offline decryption</p>
                </div>
              </div>
              <div className="flow-arrow">→</div>
              <div className="flow-step">
                <div className="step-icon">4</div>
                <div className="step-content">
                  <h4>Verify</h4>
                  <p>On-chain verification</p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="data-section">
          <div className="section-header">
            <h2>Node List</h2>
            <div className="header-actions">
              <button onClick={loadData} className="refresh-btn" disabled={isRefreshing}>
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          {!isConnected && (
            <div className="view-only-notice">
              <div className="notice-icon">👀</div>
              <div className="notice-content">
                <h4>View Only</h4>
                <p>Connect wallet for full functionality</p>
              </div>
            </div>
          )}
          <div className="data-list">
            {nodes.length === 0 ? (
              <div className="no-data">
                <p>No nodes found</p>
                <button className="create-btn" onClick={handleCreateClick}>
                  Create First Node
                </button>
              </div>
            ) : nodes.map((node, index) => (
              <div className="data-item" key={index} onClick={() => setSelectedNode(node)}>
                <div className="item-title">{node.name}</div>
                <div className="item-meta">
                  <span>Score: {node.publicValue1}</span>
                  <span>{new Date(node.timestamp * 1000).toLocaleDateString()}</span>
                </div>
                <div className="item-status">
                  {node.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                  {node.isVerified && node.decryptedValue && (
                    <span className="verified-value">Value: {node.decryptedValue}</span>
                  )}
                </div>
                <div className="item-creator">By: {node.creator.substring(0, 6)}...{node.creator.substring(38)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="charts-section">
          {renderChart()}
          {renderRealTimeBoard()}
        </div>
      </div>
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>New Node</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption</strong>
                <p>Node value encrypted with FHE (Integer only)</p>
              </div>
              <div className="form-group">
                <label>Node Name *</label>
                <input type="text" value={newNodeData.name} onChange={(e) => setNewNodeData({...newNodeData, name: e.target.value})} placeholder="Enter node name" />
              </div>
              <div className="form-group">
                <label>Value (Integer) *</label>
                <input type="number" value={newNodeData.value} onChange={(e) => setNewNodeData({...newNodeData, value: e.target.value})} placeholder="Enter integer value" />
                <div className="data-type-label">FHE Encrypted</div>
              </div>
              <div className="form-group">
                <label>Description</label>
                <input type="text" value={newNodeData.description} onChange={(e) => setNewNodeData({...newNodeData, description: e.target.value})} placeholder="Enter description" />
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button onClick={createNode} disabled={creatingNode || isEncrypting || !newNodeData.name || !newNodeData.value} className="submit-btn">
                {creatingNode || isEncrypting ? "Creating..." : "Create Node"}
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedNode && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Node Details</h2>
              <button onClick={() => { setSelectedNode(null); setDecryptedValue(null); }} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="node-info">
                <div className="info-item">
                  <span>Name:</span>
                  <strong>{selectedNode.name}</strong>
                </div>
                <div className="info-item">
                  <span>Creator:</span>
                  <strong>{selectedNode.creator.substring(0, 6)}...{selectedNode.creator.substring(38)}</strong>
                </div>
                <div className="info-item">
                  <span>Created:</span>
                  <strong>{new Date(selectedNode.timestamp * 1000).toLocaleDateString()}</strong>
                </div>
                <div className="info-item">
                  <span>Public Score:</span>
                  <strong>{selectedNode.publicValue1}</strong>
                </div>
              </div>
              <div className="data-section">
                <h3>Encrypted Data</h3>
                <div className="data-row">
                  <div className="data-label">Value:</div>
                  <div className="data-value">
                    {selectedNode.isVerified && selectedNode.decryptedValue ? 
                      `${selectedNode.decryptedValue} (Verified)` : 
                      decryptedValue !== null ? 
                      `${decryptedValue} (Decrypted)` : 
                      "🔒 Encrypted"
                    }
                  </div>
                  {!isConnected ? (
                    <button className="decrypt-btn disabled" title="Connect wallet to decrypt">🔐 Connect to Decrypt</button>
                  ) : !isInitialized ? (
                    <button className="decrypt-btn disabled" title="FHEVM initializing">⏳ Initializing</button>
                  ) : (
                    <button className={`decrypt-btn ${(selectedNode.isVerified || decryptedValue !== null) ? 'decrypted' : ''}`} onClick={async () => {
                      if (selectedNode.isVerified || decryptedValue !== null) {
                        setDecryptedValue(null);
                        return;
                      }
                      const val = await handleDecryptClick(selectedNode.id);
                      if (val !== null) setDecryptedValue(val);
                    }} disabled={isDecrypting}>
                      {isDecrypting ? "Decrypting..." : selectedNode.isVerified ? "Verified" : decryptedValue !== null ? "Re-decrypt" : "Decrypt"}
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => { setSelectedNode(null); setDecryptedValue(null); }} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
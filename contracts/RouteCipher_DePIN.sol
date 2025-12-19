pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract CipherDePINOptimizer is ZamaEthereumConfig {
    
    struct CipherData {
        string identifier;              
        euint32 encryptedCoordinate;    
        uint256 publicMetric;           
        string description;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedCoordinate;    
        bool isVerified;               
    }
    
    mapping(string => CipherData) public cipherData;
    
    string[] public cipherIds;
    
    event CipherDataCreated(string indexed cipherId, address indexed creator);
    event DecryptionVerified(string indexed cipherId, uint32 decryptedCoordinate);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createCipherData(
        string calldata cipherId,
        string calldata identifier,
        externalEuint32 encryptedCoordinate,
        bytes calldata inputProof,
        uint256 publicMetric,
        string calldata description
    ) external {
        require(bytes(cipherData[cipherId].identifier).length == 0, "Cipher data already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedCoordinate, inputProof)), "Invalid encrypted input");
        
        cipherData[cipherId] = CipherData({
            identifier: identifier,
            encryptedCoordinate: FHE.fromExternal(encryptedCoordinate, inputProof),
            publicMetric: publicMetric,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedCoordinate: 0,
            isVerified: false
        });
        
        FHE.allowThis(cipherData[cipherId].encryptedCoordinate);
        
        FHE.makePubliclyDecryptable(cipherData[cipherId].encryptedCoordinate);
        
        cipherIds.push(cipherId);
        
        emit CipherDataCreated(cipherId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata cipherId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(cipherData[cipherId].identifier).length > 0, "Cipher data does not exist");
        require(!cipherData[cipherId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(cipherData[cipherId].encryptedCoordinate);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        cipherData[cipherId].decryptedCoordinate = decodedValue;
        cipherData[cipherId].isVerified = true;
        
        emit DecryptionVerified(cipherId, decodedValue);
    }
    
    function getEncryptedCoordinate(string calldata cipherId) external view returns (euint32) {
        require(bytes(cipherData[cipherId].identifier).length > 0, "Cipher data does not exist");
        return cipherData[cipherId].encryptedCoordinate;
    }
    
    function getCipherData(string calldata cipherId) external view returns (
        string memory identifier,
        uint256 publicMetric,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedCoordinate
    ) {
        require(bytes(cipherData[cipherId].identifier).length > 0, "Cipher data does not exist");
        CipherData storage data = cipherData[cipherId];
        
        return (
            data.identifier,
            data.publicMetric,
            data.description,
            data.creator,
            data.timestamp,
            data.isVerified,
            data.decryptedCoordinate
        );
    }
    
    function getAllCipherIds() external view returns (string[] memory) {
        return cipherIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}
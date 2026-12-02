import { ContextBlock } from './TrustLevels';

 export interface ContextPacket {
     blocks: ContextBlock[];
     systemPrompt: string;
     userMessage: string;
     metadata: {
         tokenBudget: number;
         totalTokensUsed: number;
     };
 }
import dotenv from "dotenv";
import axios from "axios";
import { internalHeaders } from "../../../../shared/src/http/internalAuth.js";

dotenv.config();

const File_url = process.env.FILE_SERVICE_URL || "http://localhost:8003";
const FILE_API_TIMEOUT_MS = 20000;
const userHeaders = (userId) => ({
    ...internalHeaders(),
    "x-user-id": String(userId),
});

export const createFolder = async ({projectId, parentId, name, userId, signal}) => {
    try {
        const {data} = await axios.post(`${File_url}/create-folder`, {
            projectId,
            parentId,
            name,
        }, {headers: userHeaders(userId), timeout: FILE_API_TIMEOUT_MS, signal});

        return data;
    } catch (error) {
        console.error("Error creating folder:", error.message);
        throw error;
    }
}

export const createFile = async ({projectId, parentId, name, content="", language="plaintext", userId, signal}) => {
    try {
        const {data} = await axios.post(`${File_url}/create-file`, {
            projectId,
            parentId,
            name,
            content,
            language
        }, {headers: userHeaders(userId), timeout: FILE_API_TIMEOUT_MS, signal});

        return data;
    } catch (error) {
        console.error("Error creating file:", error.message);
        throw error;
    }
}

export const updateFile = async ({name, content="", userId, id, projectId, baseRevision, signal}) => {
    try {
        const {data} = await axios.patch(`${File_url}/update/${id}`, {
            projectId,
            name,
            content,
            ...(baseRevision ? { baseRevision } : {}),
        }, {headers: userHeaders(userId), timeout: FILE_API_TIMEOUT_MS, signal});

        return data;
    } catch (error) {
        console.error("Error updating file:", error.message);
        throw error;
    }
}

export const deleteFile = async ({userId, id, projectId, signal}) => {
    try {
        const {data} = await axios.delete(`${File_url}/${id}`, {
            headers: userHeaders(userId),
            params: { projectId },
            timeout: FILE_API_TIMEOUT_MS,
            signal,
        });

        return data;
    } catch (error) {
        console.error("Error deleting file:", error.message);
        throw error;
    }
}

export const restoreDeleted = async ({userId, batchId, projectId, signal}) => {
    try {
        const {data} = await axios.patch(
            `${File_url}/restore/${batchId}`,
            {},
            {
                headers: userHeaders(userId),
                params: {projectId},
                timeout: FILE_API_TIMEOUT_MS,
                signal,
            },
        );

        return data;
    } catch (error) {
        console.error("Error restoring deleted file:", error.message);
        throw error;
    }
}

export const getTree = async ({userId, projectId, signal}) => {
    try {
        const {data} = await axios.get(`${File_url}/tree/${projectId}`, {
            headers: userHeaders(userId),
            timeout: FILE_API_TIMEOUT_MS,
            signal,
        });

        return data;
    } catch (error) {
        console.error("Error fetching file tree:", error.message);
        throw error;
    }
}

export const getFile = async ({userId, id, projectId, signal}) => {
    try {
        const {data} = await axios.get(`${File_url}/${id}`, {
            headers: userHeaders(userId),
            params: { projectId },
            timeout: FILE_API_TIMEOUT_MS,
            signal,
        });

        return data;
    } catch (error) {
        console.error("Error fetching file:", error.message);
        throw error;
    }
}

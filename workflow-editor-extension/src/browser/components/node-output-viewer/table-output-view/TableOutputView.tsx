import { IData } from "@continuum/core";
import { Box, Typography } from "@mui/material";
import { DataGrid, GridColDef, GridPaginationModel } from "@mui/x-data-grid";
import React, { useCallback, useEffect, useState } from "react";
import { isReadableOutputReference } from "../../../../common/NodeOutputAddress";
import DataService from "../../../service/DataService";
import { JsonCellRenderer } from "./JsonCellRenderer";
import { JsonViewerDialog } from "./JsonViewerDialog";
import { SvgCellRenderer } from "./SvgCellRenderer";
import { SvgViewerDialog } from "./SvgViewerDialog";

const dataService = new DataService();

/**
 * Shown when the api-server answers 404: not your run, a run whose outputs were stored before platform 0.0.23 (or by a
 * worker not rebuilt against it, so they are not under the workflow id), or a run that is gone.
 */
export const OUTPUT_NOT_AVAILABLE = "Output not available";

/**
 * Shown when the stored output value is not a readable remote reference (an error text, a malformed value) rather
 * than a location the api-server can read.
 */
export const NO_READABLE_LOCATION = "This output has no readable location";

export interface TableOutputViewProps {
    /** Workflow id of the run being viewed: the run the output is read from. */
    workflowId: string;
    /** Id of the node whose output is shown; the run viewer already holds it. */
    nodeId: string;
    /** Output port id of the node; the selected port in the Node Outputs dialog. */
    outputId: string;
    outputData: IData;
}

export function TableOutputView({workflowId, nodeId, outputId, outputData}: TableOutputViewProps) {
    const [rows, setRows] = React.useState<any[]>([]);
    const [rowsCount, setRowsCount] = React.useState<number>(0);
    const [columns, setColumns] = React.useState<GridColDef<any>[]>([]);
    const [page, setPage] = React.useState<number>(0);
    const [pageSize, setPageSize] = React.useState<number>(25);
    const [loading, setLoading] = React.useState<boolean>(true);
    // A message instead of a table: the output cannot be shown (404) or could not be loaded (network or server error).
    const [unavailable, setUnavailable] = React.useState<string | null>(null);
    const [jsonViewerOpen, setJsonViewerOpen] = useState(false);
    const [selectedJsonValue, setSelectedJsonValue] = useState<any>(null);
    const [svgViewerOpen, setSvgViewerOpen] = useState(false);
    const [selectedSvgContent, setSelectedSvgContent] = useState<string | null>(null);

    const deserializeCell = (cell: any): any => {
        // Decode base64 value to string
        const valueString = atob(cell.value);

        switch(cell.contentType) {
            case "application/vnd.continuum.x-string":
                return valueString;
            case "application/vnd.continuum.x-int":
                return parseInt(valueString, 10);
            case "application/vnd.continuum.x-long":
                return BigInt(valueString);
            case "application/vnd.continuum.x-float":
                return parseFloat(valueString);
            case "application/vnd.continuum.x-double":
                return parseFloat(valueString);
            case "application/vnd.continuum.x-boolean":
                return valueString.toLowerCase() === "true";
            case "application/json":
                return JSON.parse(valueString);
            case "image/svg+xml":
                return { __type: "svg", content: valueString };
            default:
                console.warn(`Unsupported content type: ${cell.contentType}`);
                return valueString;
        }
    };

    useEffect(()=>{
        // A response that arrives after the view moved on (another page, another output, closed) must not be applied.
        let stale = false;
        // A new request: a message about the previous output must not stay up while this one loads.
        setUnavailable(null);
        // A stored value that is not a readable remote reference (an error text, a malformed value) is never sent to
        // the api-server: it would only fail. The node id and output id already come from the caller.
        if (!isReadableOutputReference(outputData.data)) {
            setUnavailable(NO_READABLE_LOCATION);
            setRows([]);
            setLoading(false);
            return () => { stale = true; };
        }
        dataService.getNodeData(workflowId, nodeId, outputId, page, pageSize).then((result) => {
            if (stale) {
                return;
            }
            if (result.kind === "not-found") {
                // 404: not your run, a run whose outputs are not stored under its workflow id, or a run that is gone.
                setUnavailable(OUTPUT_NOT_AVAILABLE);
                setRows([]);
                setLoading(false);
                return;
            }
            if (result.kind === "error") {
                setUnavailable(`Could not load this output. ${result.message}`);
                setRows([]);
                setLoading(false);
                return;
            }
            const data = result.page;
            if (Array.isArray(data.data) && data.data.length > 0) {
                // console.log(`Page: ${JSON.stringify(data)}`)
                setRowsCount(data.totalElements);
                setRows(data.data.map((row: Array<any>, idx: number) => {
                    let newRow: any = {id: idx};
                    row.forEach((cell: any) => {
                        newRow[cell.name] = deserializeCell(cell);
                    });
                    return newRow;
                }));
                setColumns(data.data[0].map((cell: any) => ({
                    field: cell.name,
                    headerName: cell.name,
                    flex: 1,
                    minWidth: 150,
                    renderCell: (params: any) => {
                        // Render SVG content with expand button
                        if (typeof params.value === 'object' && params.value !== null && params.value.__type === 'svg') {
                            return <SvgCellRenderer
                                svgContent={params.value.content}
                                onClick={(svg) => {
                                    setSelectedSvgContent(svg);
                                    setSvgViewerOpen(true);
                                }}
                            />;
                        }
                        if (typeof params.value === 'object' && params.value !== null) {
                            return <JsonCellRenderer
                                value={params.value}
                                onClick={(value) => {
                                    setSelectedJsonValue(value);
                                    setJsonViewerOpen(true);
                                }}
                            />;
                        }
                        // Handle boolean values explicitly (they don't render as text by default)
                        if (typeof params.value === 'boolean') {
                            return params.value ? 'true' : 'false';
                        }
                        return params.value;
                    }
                })));
                setLoading(false);
            } else {
                // A page with no rows is a result, not a reason to keep the spinner up forever.
                setRowsCount(typeof data.totalElements === "number" ? data.totalElements : 0);
                setRows([]);
                setLoading(false);
            }
        });
        return () => {
            stale = true;
        };
    }, [workflowId, nodeId, outputId, outputData, page, pageSize, setRowsCount, setRows, setColumns]);

    const onPaginationModelChange = useCallback((model: GridPaginationModel)=>{
        setRows([]);
        // setColumns([]);
        setPage(model.page);
        setPageSize(model.pageSize);
        setLoading(true);
    }, [setPage, setPageSize]);

    return (
        <>
            {unavailable !== null ? (
                <Box
                    data-testid="node-output-unavailable"
                    role="status"
                    sx={{display: "flex", alignItems: "center", justifyContent: "center", width: "100%", height: "100%", minHeight: 120, p: 2}}>
                    <Typography variant="body1" color="text.secondary">
                        {unavailable}
                    </Typography>
                </Box>
            ) : (
            <DataGrid
                data-testid="node-output-table"
                rows={rows}
                rowCount={rowsCount}
                columns={columns}
                pageSizeOptions={[5, 25, 50, 100]}
                paginationMode="server"
                paginationModel={{
                    page: page,
                    pageSize: pageSize
                }}
                onPaginationModelChange={onPaginationModelChange}
                loading={loading}
                sx={{
                    width: "100%",
                    height: "100%",
                    minWidth: 0,
                    minHeight: 0,
                    "& .MuiDataGrid-virtualScroller": {
                        overflowY: "auto", // Make only the rows scrollable
                    },
                    "& .MuiDataGrid-columnHeaders": {
                        position: "sticky",
                        top: 0,
                        zIndex: 1, // Ensure the header stays on top
                    },
                    "& .MuiDataGrid-footerContainer": {
                        position: "sticky",
                        bottom: 0,
                        zIndex: 1, // Ensure the footer stays on top
                    }
                }}/>
            )}
            <JsonViewerDialog
                open={jsonViewerOpen}
                value={selectedJsonValue}
                onClose={() => setJsonViewerOpen(false)}
            />
            <SvgViewerDialog
                open={svgViewerOpen}
                svgContent={selectedSvgContent}
                onClose={() => setSvgViewerOpen(false)}
            />
        </>
    );
}